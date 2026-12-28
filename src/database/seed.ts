import { Evento } from '../eventos/evento.entity.js';
import { sembrarEventos } from '../eventos/eventos-de-ejemplo.js';
import dataSource from './data-source.js';

// Se revisa después de importar data-source.js, que es quien carga el .env.
if (process.env.NODE_ENV === 'production') {
  console.error(
    'No se insertó nada: los eventos de ejemplo no se pueden crear con NODE_ENV=production.',
  );
  process.exit(1);
}

await dataSource.initialize();
try {
  const agregados = await sembrarEventos(dataSource.getRepository(Evento));
  console.log(
    agregados > 0
      ? `Se agregaron ${agregados} eventos de ejemplo.`
      : 'Los eventos de ejemplo ya existían: no se agregó ninguno.',
  );
} finally {
  await dataSource.destroy();
}
