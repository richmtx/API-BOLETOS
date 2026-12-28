import { In, Repository } from 'typeorm';
import { Evento } from './evento.entity.js';

type DatosEvento = Pick<
  Evento,
  | 'nombre'
  | 'descripcion'
  | 'lugar'
  | 'fecha'
  | 'precioCentavos'
  | 'boletosDisponibles'
>;

// Ciudad de México está en UTC-6 todo el año, sin horario de verano.
const HORAS_A_UTC = 6;

/** Hora de Ciudad de México, contando los días a partir de hoy. */
function dentroDe(hoy: Date, dias: number, hora: number, minutos = 0): Date {
  const local = new Date(hoy.getTime() - HORAS_A_UTC * 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + dias,
      hora + HORAS_A_UTC,
      minutos,
    ),
  );
}

export function crearEventosDeEjemplo(hoy: Date): DatosEvento[] {
  return [
    {
      nombre: 'Los Faroles de Abril: Gira Luz de Barrio',
      descripcion:
        'La banda de rock Los Faroles de Abril presenta en vivo las canciones de su nuevo disco, Luz de Barrio, junto con sus temas más conocidos.',
      lugar: 'Foro Jacaranda, Ciudad de México',
      fecha: dentroDe(hoy, 21, 20, 30),
      precioCentavos: 65000,
      boletosDisponibles: 1200,
    },
    {
      nombre: 'Marina Solveira: Noche de Boleros',
      descripcion:
        'Un concierto íntimo de voz, piano y guitarra con boleros originales. Cupo muy limitado.',
      lugar: 'Salón Agua Clara, Guadalajara, Jalisco',
      fecha: dentroDe(hoy, 10, 21),
      precioCentavos: 48000,
      boletosDisponibles: 8,
    },
    {
      nombre: 'La casa de los relojes dormidos',
      descripcion:
        'Tres hermanos vuelven a la casa familiar y descubren que cada reloj guarda un secreto. Obra de teatro de la compañía Telón de Papel.',
      lugar: 'Teatro La Buganvilia, Puebla, Puebla',
      fecha: dentroDe(hoy, 35, 19),
      precioCentavos: 32000,
      boletosDisponibles: 280,
    },
    {
      nombre: 'Beto Carranzuela: Se me hizo tarde',
      descripcion:
        'Noche de comedia en vivo sobre el tráfico, la familia y las excusas para llegar tarde. Para mayores de 18 años.',
      lugar: 'Foro El Comal, Monterrey, Nuevo León',
      fecha: dentroDe(hoy, 16, 21, 30),
      precioCentavos: 25000,
      boletosDisponibles: 150,
    },
    {
      nombre: 'Festival Raíz y Viento',
      descripcion:
        'Un día completo de música, cocina regional y talleres al aire libre, con doce agrupaciones independientes en dos escenarios.',
      lugar: 'Parque Los Flamboyanes, Mérida, Yucatán',
      fecha: dentroDe(hoy, 75, 13),
      precioCentavos: 145000,
      boletosDisponibles: 5000,
    },
    {
      nombre: 'Conferencia Código Abierto en Español',
      descripcion:
        'Charlas y talleres sobre desarrollo web, bases de datos y colaboración en proyectos de código abierto, para todos los niveles.',
      lugar: 'Centro de Convenciones Cantera Rosa, Querétaro, Querétaro',
      fecha: dentroDe(hoy, 50, 9),
      precioCentavos: 89900,
      boletosDisponibles: 450,
    },
  ];
}

/**
 * Agrega los eventos de ejemplo cuyo nombre todavía no existe y devuelve cuántos
 * agregó. Nunca modifica ni borra los que ya están.
 */
export async function sembrarEventos(
  repositorio: Repository<Evento>,
  hoy = new Date(),
): Promise<number> {
  const eventos = crearEventosDeEjemplo(hoy);
  const existentes = await repositorio.find({
    select: { id: true, nombre: true },
    where: { nombre: In(eventos.map(({ nombre }) => nombre)) },
  });
  const nombres = new Set(existentes.map(({ nombre }) => nombre));
  const faltantes = eventos.filter(({ nombre }) => !nombres.has(nombre));
  if (faltantes.length > 0) {
    await repositorio.insert(faltantes);
  }
  return faltantes.length;
}
