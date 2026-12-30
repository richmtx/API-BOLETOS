# Boletera API

La API de una boletera de conciertos: aparta boletos, confirma pagos con Stripe y envía cada boleto por correo con su código QR.

Está hecha con NestJS, MySQL y Redis, y lleva los eventos, las órdenes, los pagos y los correos. Su front, hecho con Angular, está en [WEB-BOLETERA](https://github.com/richmtx/WEB-BOLETERA). Es una demostración de portafolio: los eventos son ficticios y solo funciona con el modo de prueba de Stripe, así que no hay cobros reales. Si la clave de Stripe no es de prueba, la API no arranca.

## Cómo viaja una compra

```mermaid
flowchart TD
    A["Se apartan los boletos y se crea la orden"] --> B{"¿Se paga a tiempo?"}

    B -- "Sí" --> C["Pago en la página de Stripe"]
    C --> D["Stripe avisa a la API, que verifica la firma"]
    D --> E[("Cola de avisos")]
    E --> F["En una transacción: orden pagada y boletos creados"]
    F --> G[("Cola de correos")]
    G --> H{"¿Salió el correo?"}
    H -- "No: espera y reintenta" --> G
    H -- "Sí" --> I["El comprador recibe sus boletos con QR"]

    B -- "No" --> J[("Cola de expiraciones")]
    J --> K["Se cierra la sesión de pago y se cancela la orden"]
    K --> L["Los boletos vuelven a la venta"]
```

Las tres colas usan BullMQ sobre Redis. Cada paso se guarda en una bitácora en MySQL y se transmite en vivo con Server-Sent Events. Con eso, el front dibuja este tablero:

![Tablero con forma de línea de metro y seis estaciones: Apartado, Pago, Aviso de Stripe, Cola, Boletos y Correo. Abajo dice que el correo falló 3 veces y se recuperó solo en 37 segundos](docs/capturas/detras-de-camaras.webp)

En esta compra se simularon 3 fallas del correo. La cola esperó 5, 10 y 20 segundos, y el cuarto intento salió sin que nadie interviniera.

## Problemas que resuelve

### Dos personas compran el último boleto al mismo tiempo

**Qué podría salir mal:** las dos peticiones leen que queda 1 boleto y ambas lo venden.

**Cómo se evita:** la orden se crea en una transacción que bloquea la fila del evento (`SELECT … FOR UPDATE`). La segunda petición espera a que termine la primera, ve que ya no quedan boletos y recibe un error 409.

Está en [`ordenes.service.ts`](src/ordenes/ordenes.service.ts).

### Stripe envía el mismo aviso más de una vez

**Qué podría salir mal:** una sola compra genera boletos o correos repetidos.

**Cómo se evita:** el id del aviso es la llave primaria de la tabla `webhook_eventos` y se guarda en la misma transacción que marca la orden como pagada y crea los boletos. Si el aviso ya existe, no se vuelve a procesar. Además, los trabajos de las colas usan el id del aviso y el de la orden, así que uno repetido no se agrega.

Está en [`webhooks.processor.ts`](src/webhooks/webhooks.processor.ts) y [`correos.service.ts`](src/correos/correos.service.ts).

### Alguien falsifica un aviso de pago

**Qué podría salir mal:** alguien llama al webhook directamente y obtiene boletos sin pagar.

**Cómo se evita:** la API verifica la firma de Stripe con el cuerpo original de la petición y responde 400 si no es válida. Después comprueba que la sesión de pago, el monto y la moneda correspondan a la orden. Si algo no coincide, el aviso queda registrado como rechazado, con el motivo, y no se crean boletos.

La firma se verifica en [`webhooks.service.ts`](src/webhooks/webhooks.service.ts) y los datos, en [`webhooks.processor.ts`](src/webhooks/webhooks.processor.ts).

### El servidor de correo está caído

**Qué podría salir mal:** el comprador paga y nunca recibe sus boletos, o el pago falla por culpa del correo.

**Cómo se evita:** el correo va en su propia cola y empieza cuando el pago y los boletos ya están guardados. Se intenta hasta 8 veces, con una espera que empieza en 5 segundos y se duplica en cada falla: en total, unos 10 minutos. Mientras tanto, los boletos se pueden consultar desde la API.

Está en [`correos.cola.ts`](src/correos/correos.cola.ts) y [`correos.processor.ts`](src/correos/correos.processor.ts).

### Alguien aparta boletos y no paga

**Qué podría salir mal:** los boletos quedan bloqueados para siempre, o se liberan justo cuando el comprador está pagando.

**Cómo se evita:** cada orden vence a los 15 minutos, un plazo que se puede cambiar. Antes de cancelarla, la API cierra su sesión de pago en Stripe para que ya no se pueda pagar. Si ya se pagó, no la cancela y espera el aviso. Cada 5 minutos, una revisión busca órdenes vencidas que hayan quedado sin procesar, por ejemplo porque Redis estaba caído.

Está en [`expiraciones.service.ts`](src/expiraciones/expiraciones.service.ts).

## El correo

<p align="center">
  <img align="top" src="docs/capturas/correo-escritorio.webp" width="64%" alt="Correo en escritorio: cartel del Festival Raíz y Viento con un sol rojo entre hojas verdes, el resumen del pago por 2,900 pesos y dos boletos, uno amarillo y otro rosa, cada uno con su código QR">
  <img align="top" src="docs/capturas/correo-celular.webp" width="32%" alt="El mismo correo en un celular: el cartel, el resumen y los dos boletos ocupan todo el ancho">
</p>

Las capturas salen de la plantilla real, con un comprador y códigos inventados.

No hay archivos de imagen de los eventos: cada cartel se dibuja con código.

1. **Se deduce el tipo de evento** por las palabras de su nombre y descripción. Hay siete familias de dibujos: rock, boleros, teatro, comedia, festival, conferencia y general.
2. **Se dibuja en SVG.** El id del evento es la semilla de un generador de números pseudoaleatorios, así que un evento siempre obtiene el mismo dibujo.
3. **Se convierte a PNG** con resvg, porque muchos clientes de correo no muestran SVG. Los últimos 20 carteles se guardan en memoria para no repetir el trabajo.

El front usa la misma lógica, y [una prueba](src/correos/cartel/diseno-cartel.spec.ts) compara los dibujos de la API con valores de referencia tomados de él. Los boletos toman sus colores del cartel. Si el dibujo falla, el correo sale con un encabezado de color y texto, y los boletos llegan de todas formas.

El dibujo está en [`src/correos/cartel/`](src/correos/cartel/) y el armado del correo, en [`plantilla-boletos.ts`](src/correos/plantilla-boletos.ts).

## Endpoints

| Método | Ruta | Qué hace |
| --- | --- | --- |
| GET | `/` | Responde `Hello World!`; sirve para saber si la API está encendida |
| GET | `/eventos` | Lista los eventos, ordenados por fecha |
| GET | `/eventos/:id` | Devuelve un evento |
| POST | `/eventos` | Crea un evento |
| POST | `/ordenes` | Aparta de 1 a 10 boletos y crea la orden |
| GET | `/ordenes/:id` | Devuelve una orden y su estado: `pendiente`, `pagada` o `cancelada` |
| POST | `/ordenes/:id/pago` | Devuelve la dirección de la página de pago de Stripe |
| GET | `/ordenes/:id/boletos` | Lista los códigos de los boletos de una orden pagada |
| GET | `/ordenes/:id/bitacora` | Lista los pasos por los que ha pasado la orden |
| GET | `/ordenes/:id/bitacora/en-vivo` | Transmite esos pasos con Server-Sent Events, hasta 5 conexiones por orden |
| POST | `/ordenes/:id/fallas-correo` | Hace fallar a propósito de 0 a 3 envíos del correo; solo con `MODO_DEMO=true` y antes de pagar |
| POST | `/webhooks/stripe` | Recibe los avisos de pago de Stripe |

### Ejemplo: crear una orden

```http
POST /ordenes HTTP/1.1
Host: localhost:3000
Content-Type: application/json

{
  "eventoId": 5,
  "nombreComprador": "Valeria Montes",
  "correoComprador": "valeria.montes@ejemplo.com",
  "cantidad": 2
}
```

Respuesta `201 Created`:

```json
{
  "id": "3f0c9a52-7d41-4e8b-9c36-5a1b2e7f8d04",
  "eventoId": 5,
  "nombreComprador": "Valeria Montes",
  "correoComprador": "valeria.montes@ejemplo.com",
  "cantidad": 2,
  "precioUnitarioCentavos": 145000,
  "totalCentavos": 290000,
  "estado": "pendiente",
  "expiraEn": "2026-12-30T02:36:05.120Z",
  "fallasCorreoSimuladas": 0,
  "creadoEn": "2026-12-30T02:21:05.127Z",
  "actualizadoEn": "2026-12-30T02:21:05.127Z"
}
```

Los precios van en centavos y las fechas, en UTC. Si no hay boletos suficientes, responde 409; si algún dato no es válido, 400 con la lista de errores.

## Tecnologías

| Tecnología | Versión | Para qué se usa |
| --- | --- | --- |
| NestJS | ^12.0.1 | Estructura de la API |
| TypeScript | ^6.0.2 | Lenguaje |
| TypeORM | ^1.1.4 | Entidades, transacciones y migraciones |
| mysql2 | ^3.27.0 | Conexión con MySQL |
| BullMQ | ^6.9.3 | Colas, reintentos y trabajos programados sobre Redis |
| Stripe | ^23.4.0 | Pagos y verificación de avisos |
| Nodemailer | ^11.4.1 | Envío de correos |
| resvg-js | ^2.6.2 | Conversión de los carteles de SVG a PNG |
| qrcode | ^1.5.4 | Códigos QR |
| class-validator | ^0.15.1 | Validación de los datos que llegan |
| RxJS | ^7.8.1 | Avisos en vivo |
| Vitest | ^4.1.2 | Pruebas |
| Oxlint | ^1.58.0 | Revisión del código |
| Prettier | ^3.4.2 | Formato del código |

## Cómo ejecutarla

Los pasos están pensados para Windows con PowerShell.

### 1. Instalar los requisitos

- [Git](https://git-scm.com/downloads/win).
- [Node.js](https://nodejs.org) 22.22.3 o posterior de la versión 22, 24.15 o posterior de la 24, o 26 en adelante. Incluye npm.
- [MySQL](https://dev.mysql.com/downloads/mysql/).
- Redis 5 como mínimo; BullMQ recomienda 6.2 o posterior. En Windows se puede usar [Memurai](https://www.memurai.com), que es compatible y funciona como servicio.
- Una cuenta de [Stripe](https://dashboard.stripe.com/register). No hace falta activarla para usar el modo de prueba.
- [Stripe CLI](https://docs.stripe.com/stripe-cli), para que los avisos de pago lleguen a tu computadora.
- [Mailpit](https://mailpit.axllent.org), un servidor de correo local que muestra los mensajes sin enviarlos a nadie.

Memurai, Stripe CLI y Mailpit se pueden instalar con winget:

```powershell
winget install --id Memurai.MemuraiDeveloper -e
winget install --id Stripe.StripeCli -e
winget install --id axllent.mailpit -e
```

Al terminar, abre otra ventana de PowerShell para que reconozca los comandos nuevos.

### 2. Clonar e instalar

```powershell
git clone https://github.com/richmtx/API-BOLETOS.git
cd API-BOLETOS
npm install
```

Si PowerShell no permite ejecutar `npm` por su política de scripts, escribe `npm.cmd` en su lugar.

### 3. Crear la base de datos

Abre MySQL Workbench o MySQL Command Line Client con un usuario administrador y ejecuta lo siguiente, con una contraseña tuya:

```sql
CREATE DATABASE boletera CHARACTER SET utf8mb4;
CREATE USER 'boletera'@'localhost' IDENTIFIED BY 'tu_contraseña';
GRANT ALL PRIVILEGES ON boletera.* TO 'boletera'@'localhost';
```

### 4. Configurar el archivo .env

```powershell
Copy-Item .env.example .env
notepad .env
```

Hay que completar tres valores:

- `DB_PASSWORD`: la contraseña del paso anterior.
- `STRIPE_SECRET_KEY`: en el [panel de Stripe](https://dashboard.stripe.com/test/apikeys), en modo de prueba, copia la clave secreta. Empieza con `sk_test_`.
- `STRIPE_WEBHOOK_SECRET`: la da Stripe CLI en el paso 6. Empieza con `whsec_`.

### 5. Crear las tablas y cargar los eventos de ejemplo

```powershell
npm run migration:run
npm run seed
```

`seed` agrega seis eventos ficticios. Se puede repetir: solo agrega los que falten.

### 6. Conectar Stripe

```powershell
stripe login
stripe listen --events checkout.session.completed --forward-to localhost:3000/webhooks/stripe
```

`stripe login` pide confirmar el acceso en el navegador; elige la misma cuenta o entorno de prueba del que copiaste la clave secreta. El segundo comando muestra la clave que empieza con `whsec_`: cópiala en `STRIPE_WEBHOOK_SECRET`. Deja esa ventana abierta, porque sin ella los pagos no se confirman.

### 7. Encender Mailpit

En otra ventana:

```powershell
mailpit
```

Los correos se ven en [http://localhost:8025](http://localhost:8025).

### 8. Encender la API

En otra ventana, dentro de la carpeta del proyecto:

```powershell
npm run start:dev
```

Queda en `http://localhost:3000`. Para comprobarlo, abre [http://localhost:3000/eventos](http://localhost:3000/eventos).

### 9. Hacer una compra de prueba

Lo más cómodo es usar el [front](https://github.com/richmtx/WEB-BOLETERA), que queda en `http://localhost:4200`. En la página de Stripe, paga con la tarjeta de prueba `4242 4242 4242 4242`, cualquier fecha futura y cualquier código de 3 dígitos. No uses una tarjeta real.

## Variables de entorno

| Nombre | Para qué sirve | Obligatoria | Valor por defecto |
| --- | --- | --- | --- |
| `PORT` | Puerto de la API | No | `3000` |
| `NODE_ENV` | Con `production`, impide cargar los eventos de ejemplo y pedirle a MySQL su clave pública | No | Ninguno |
| `FRONTEND_URL` | Dirección del front: define el permiso de CORS, el regreso después de pagar y el enlace del correo | No | `http://localhost:4200` |
| `ORDEN_EXPIRA_MINUTOS` | Minutos para pagar una orden, de 1 a 1440 | No | `15` |
| `MODO_DEMO` | Permite simular fallas del correo; `true` o `false` | No | `true` |
| `DB_HOST` | Servidor de MySQL | Sí | Ninguno |
| `DB_PORT` | Puerto de MySQL | Sí | Ninguno |
| `DB_USER` | Usuario de MySQL | Sí | Ninguno |
| `DB_PASSWORD` | Contraseña de MySQL | Sí | Ninguno |
| `DB_NAME` | Nombre de la base de datos | Sí | Ninguno |
| `REDIS_HOST` | Servidor de Redis | No | `127.0.0.1` |
| `REDIS_PORT` | Puerto de Redis | No | `6379` |
| `STRIPE_SECRET_KEY` | Clave secreta de prueba de Stripe | Sí | Ninguno |
| `STRIPE_WEBHOOK_SECRET` | Clave para verificar los avisos de Stripe | Sí | Ninguno |
| `SMTP_HOST` | Servidor de correo | No | `127.0.0.1` |
| `SMTP_PORT` | Puerto del servidor de correo | No | `1025` |
| `CORREO_REMITENTE` | Remitente de los correos | No | `Boletera <boletos@boletera.local>` |

[`.env.example`](.env.example) ya trae valores para todas, menos la contraseña y las claves.

## Pruebas y compilación

```powershell
npm test
npm run lint
npm run build
```

`npm test` corre las pruebas unitarias, que no necesitan MySQL, Redis ni Stripe. Cubren, entre otras cosas, los avisos repetidos y falsificados, el vencimiento de las órdenes, los reintentos del correo y el dibujo de los carteles.

`npm run test:e2e` enciende la aplicación completa, así que necesita MySQL y Redis, y usa la base de datos y las colas configuradas en `.env`. Por ahora solo comprueba la ruta `/`.

La compilación queda en `dist/` y se enciende con `npm run start:prod`.

## Estructura de carpetas

```text
src/
├── eventos/         Eventos y datos de ejemplo
├── ordenes/         Apartado de boletos
├── pagos/           Sesiones de pago de Stripe
├── webhooks/        Avisos de Stripe y confirmación del pago
├── boletos/         Creación y consulta de boletos
├── correos/         Cola, plantilla y envío del correo
│   └── cartel/      Dibujo de los carteles y tipografías
├── expiraciones/    Órdenes que vencen sin pagarse
├── bitacora/        Pasos de cada orden y transmisión en vivo
├── comun/           Configuración y ayudas compartidas
└── database/        Conexión, migraciones y carga de ejemplos
test/                Prueba e2e
docs/capturas/       Imágenes de este README
```

## Limitaciones

Es una demostración para ejecutarse en una computadora, no un sistema listo para publicarse. Esto es lo que falta:

- **No hay usuarios ni permisos.** Cualquiera que alcance la API puede crear eventos. Y quien tenga el id de una orden puede ver el nombre y el correo del comprador, y sus boletos. Antes de publicarla haría falta autenticación, un rol de administrador para crear eventos y un acceso a las órdenes que no dependa solo de su id.
- **No hay límite de peticiones.** Alguien podría apartar todos los boletos de un evento con muchas órdenes y repetirlo cada vez que venzan. Haría falta un límite por persona o por dirección IP.
- **El correo no usa cifrado ni contraseña.** Está pensado para Mailpit; un servidor real necesitaría TLS y credenciales.
- **Los pagos reales están bloqueados a propósito.** Tampoco hay reembolsos: un pago rechazado por la API queda registrado y habría que devolverlo desde Stripe.
- **Si se agotan los reintentos, nadie recibe una alerta.** El trabajo fallido se conserva en Redis y el error queda en los registros, pero no hay monitoreo.
- **Un correo podría llegar dos veces** si la API se apaga justo después de enviarlo y antes de anotarlo.
- **La transmisión en vivo funciona con una sola instancia de la API**, porque las conexiones viven en su memoria. Con varias habría que repartir los pasos con Redis.
- **Los boletos no se validan en la entrada.** Cada uno tiene un código único, pero no hay un endpoint que lo marque como usado.
- **Las pruebas automáticas usan MySQL, Redis y Stripe simulados.** La compra simultánea la comprobé a mano contra MySQL, con 10 peticiones a la vez y solo una aceptada; falta automatizarla.

## Autor

Ricardo Martínez · [github.com/richmtx](https://github.com/richmtx)
