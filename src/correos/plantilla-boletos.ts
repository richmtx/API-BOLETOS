import { Logger } from '@nestjs/common';
import type { SendMailOptions } from 'nodemailer';
import QRCode from 'qrcode';
import type { BoletoNumerado } from '../boletos/listar-boletos.js';
import type { Orden } from '../ordenes/orden.entity.js';
import { disenarCartel, type Tinta } from './cartel/diseno-cartel.js';
import { formatearFecha } from './cartel/fecha-cartel.js';
import { obtenerCartel } from './cartel/imagen-cartel.js';
import { obtenerCiudad, obtenerRecinto } from './cartel/lugar.js';
import { obtenerOrillas, type OrillasBoleto } from './cartel/orillas-boleto.js';
import { elegirTintas } from './cartel/tintas.js';
import {
  crearHtml,
  LADO_QR,
  type DatosCorreo,
  type OrillasCid,
} from './html-boletos.js';

const logger = new Logger('CorreoBoletos');

const formatoPesos = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
});

type Contenido = Pick<
  SendMailOptions,
  'subject' | 'html' | 'text' | 'attachments'
>;

type Adjunto = NonNullable<SendMailOptions['attachments']>[number];

export async function crearCorreoBoletos(
  orden: Orden,
  boletos: BoletoNumerado[],
  urlFrontend: string,
): Promise<Contenido> {
  const { evento } = orden;
  const total = boletos.length;
  const { panel, tintas } = (await intentar('el diseño', () => {
    const diseno = disenarCartel(evento);
    return { panel: diseno.panel, tintas: elegirTintas(diseno) };
  })) ?? { panel: 'amarillo' as const, tintas: ['amarillo' as const] };
  const fecha = formatearFecha(evento.fecha);
  const cid = (nombre: string) => `${nombre}-${orden.id}@boletera.local`;

  const tarjetas = boletos.map(({ numero, codigo }) => ({
    numero,
    titulo: `Boleto ${numero} de ${total}`,
    codigo,
    tinta: tintas[(numero - 1) % tintas.length],
    cid: cid(`boleto-${numero}`),
  }));
  const [cartel, orillas, codigosQr] = await Promise.all([
    intentar('el cartel', () => obtenerCartel(evento)),
    intentar('las orillas de los boletos', () =>
      reunirOrillas(tarjetas.map(({ tinta }) => tinta)),
    ),
    Promise.all(tarjetas.map(({ codigo }) => dibujarQr(codigo))),
  ]);

  const datos: DatosCorreo = {
    comprador: orden.nombreComprador,
    evento: evento.nombre,
    fecha,
    recinto: obtenerRecinto(evento.lugar),
    ciudad: obtenerCiudad(evento.lugar),
    detalles: [
      ['Fecha', fecha.larga[0].toUpperCase() + fecha.larga.slice(1)],
      ['Hora', `${fecha.hora} (hora de Ciudad de México)`],
      ...ubicar(evento.lugar),
      ['Cantidad', total === 1 ? '1 boleto' : `${total} boletos`],
    ],
    total: formatoPesos.format(orden.totalCentavos / 100),
    indicacion:
      total === 1
        ? 'Enseña el código en la entrada. No lo compartas: es tu acceso.'
        : 'Cada persona enseña un código distinto en la entrada. No los compartas con nadie más.',
    enlace: `${urlFrontend}/ordenes/${encodeURIComponent(orden.id)}`,
    panel,
    cartel: cartel && { ...cartel, cid: cid('cartel') },
    orillas: new Map(
      [...(orillas ?? [])].map(([tinta]): [Tinta, OrillasCid] => [
        tinta,
        {
          arriba: cid(`orilla-${tinta}-arriba`),
          troquel: cid(`orilla-${tinta}-troquel`),
          abajo: cid(`orilla-${tinta}-abajo`),
        },
      ]),
    ),
    boletos: tarjetas,
  };

  return {
    subject: `Tus boletos para ${evento.nombre}`,
    text: crearTexto(datos),
    html: crearHtml(datos),
    attachments: [
      ...(cartel ? [adjuntar('cartel.png', cid('cartel'), cartel.png)] : []),
      ...[...(orillas ?? [])].flatMap(([tinta, partes]) =>
        Object.entries(partes).map(([parte, png]: [string, Buffer]) =>
          adjuntar(
            `orilla-${tinta}-${parte}.png`,
            cid(`orilla-${tinta}-${parte}`),
            png,
          ),
        ),
      ),
      ...tarjetas.map((boleto, i) =>
        adjuntar(`boleto-${boleto.numero}.png`, boleto.cid, codigosQr[i]),
      ),
    ],
  };
}

/** El diseño nunca impide que lleguen los boletos: sin imagen hay una versión simple. */
async function intentar<T>(
  que: string,
  dibujar: () => T | Promise<T>,
): Promise<T | null> {
  try {
    return await dibujar();
  } catch (error) {
    logger.warn(
      `No se pudo dibujar ${que}; el correo usará su versión simple: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

async function reunirOrillas(
  tintas: Tinta[],
): Promise<Map<Tinta, OrillasBoleto>> {
  return new Map(
    await Promise.all(
      [...new Set(tintas)].map(
        async (tinta): Promise<[Tinta, OrillasBoleto]> => [
          tinta,
          await obtenerOrillas(tinta),
        ],
      ),
    ),
  );
}

function dibujarQr(codigo: string): Promise<Buffer> {
  // El margen blanco va dentro de la imagen: así el QR se puede leer aunque el
  // cliente de correo oscurezca el fondo.
  return QRCode.toBuffer(codigo, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: LADO_QR * 2,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

/** "Recinto, Ciudad, Estado" en dos renglones; el segundo conserva el estado. */
function ubicar(lugar: string): [string, string][] {
  const ciudad = lugar.split(',').slice(1).join(',').trim();
  return [
    ['Recinto', obtenerRecinto(lugar) || lugar],
    ...(ciudad ? [['Ciudad', ciudad] as [string, string]] : []),
  ];
}

function adjuntar(filename: string, cid: string, content: Buffer): Adjunto {
  return {
    filename,
    cid,
    content,
    contentType: 'image/png',
    contentDisposition: 'inline',
  };
}

function crearTexto(datos: DatosCorreo): string {
  return [
    `¡Nos vemos ahí, ${datos.comprador}!`,
    `Tu pago está confirmado. ${datos.boletos.length === 1 ? 'Este es tu boleto' : 'Estos son tus boletos'} para ${datos.evento}.`,
    [...datos.detalles, ['Total', `${datos.total} MXN`]]
      .map(([nombre, valor]) => `${nombre}: ${valor}`)
      .join('\n'),
    datos.boletos
      .map(({ titulo, codigo }) => `${titulo}: ${codigo}`)
      .join('\n'),
    datos.indicacion,
    `Ver mis boletos: ${datos.enlace}`,
    'Boletera es un proyecto de demostración y tu pago fue de prueba: no se hizo ningún cargo.',
  ].join('\n\n');
}
