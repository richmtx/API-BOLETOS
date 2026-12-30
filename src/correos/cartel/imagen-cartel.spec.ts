import { Resvg } from '@resvg/resvg-js';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as dibujo from './dibujar-png.js';
import { LIMITE_CARTELES, obtenerCartel } from './imagen-cartel.js';
import { crearSvgCartel, type EventoCartel } from './svg-cartel.js';

const eventoDePrueba = (cambios: Partial<EventoCartel> = {}): EventoCartel => ({
  id: 25,
  nombre: 'Los Faroles de Abril: Gira Luz de Barrio',
  descripcion: 'La banda de rock presenta su nuevo disco.',
  lugar: 'Foro Jacaranda, Ciudad de México',
  fecha: new Date('2027-01-18T02:30:00Z'),
  ...cambios,
});

const svgDeTexto = (tipografia: string, peso: number, texto: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="60"><text x="5" y="45" font-family="${tipografia}" font-weight="${peso}" font-size="40">${texto}</text></svg>`;

const TIPOGRAFIAS = join(import.meta.dirname, 'tipografias');

/** Cuenta los pixeles con tinta usando las mismas tipografías que el correo. */
const contarTinta = (svg: string) => {
  const { pixels } = new Resvg(svg, {
    font: {
      loadSystemFonts: false,
      fontFiles: readdirSync(TIPOGRAFIAS)
        .filter((archivo) => archivo.endsWith('.ttf'))
        .map((archivo) => join(TIPOGRAFIAS, archivo)),
    },
  }).render();
  let tinta = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) tinta++;
  return tinta;
};

describe('dibujarPng', () => {
  it.each([
    ['League Gothic', 400],
    ['Archivo', 700],
  ])('el texto en %s sí se dibuja', async (tipografia, peso) => {
    const svg = svgDeTexto(tipografia, peso, 'ÁÑ 2027');
    expect(contarTinta(svg)).toBeGreaterThan(500);
    // Por el camino real: con texto y sin él no puede salir la misma imagen.
    const vacio = svgDeTexto(tipografia, peso, '');
    expect(await dibujo.dibujarPng(svg, 300)).not.toEqual(
      await dibujo.dibujarPng(vacio, 300),
    );
  });

  it('cada texto usa su propia tipografía', async () => {
    // Si falta un archivo, resvg usa el otro sin avisar.
    const [cartel, datos] = await Promise.all([
      dibujo.dibujarPng(svgDeTexto('League Gothic', 400, 'ÁÑ 2027'), 300),
      dibujo.dibujarPng(svgDeTexto('Archivo', 700, 'ÁÑ 2027'), 300),
    ]);
    expect(cartel).not.toEqual(datos);
  });

  it('sin tipografías el texto desaparece sin marcar error', () => {
    // Confirma que contar la tinta sí detecta el problema.
    const svg = svgDeTexto('League Gothic', 400, 'ÁÑ 2027');
    const font = { loadSystemFonts: false, fontFiles: [] };
    const { pixels } = new Resvg(svg, { font }).render();
    expect(pixels.every((valor) => valor === 0)).toBe(true);
  });
});

describe('crearSvgCartel', () => {
  it('escapa el texto y conserva su forma con nombres peligrosos', () => {
    const { svg } = crearSvgCartel(
      eventoDePrueba({
        nombre: '</svg><script>alert("1")</script> & más',
        lugar: "<b>Foro</b> 'X', <image href=x>",
      }),
    );
    expect(svg.match(/<\/svg>/g)).toHaveLength(1);
    expect(svg).not.toMatch(/<script|<b>|<image/i);
    expect(svg).toContain('&lt;/SVG&gt;');
    expect(() => new Resvg(svg)).not.toThrow();
  });

  it('un nombre de 150 letras cabe en el cartel', () => {
    const { svg, alto } = crearSvgCartel(
      eventoDePrueba({
        nombre: 'Improvisación contemporánea '.repeat(6).slice(0, 150),
        lugar: `${'Centro cultural '.repeat(9)}, ${'San Cristóbal '.repeat(4)}`,
      }),
    );
    expect(alto).toBeLessThan(700);
    for (const [, y] of svg.matchAll(/<text x="[^"]+" y="([^"]+)"/g)) {
      expect(Number(y)).toBeGreaterThanOrEqual(0);
      expect(Number(y)).toBeLessThan(alto);
    }
  });

  it.each(['東京の夜', 'Rock 🎸', 'Музыка'])(
    'rechaza letras que sus tipografías no tienen: %s',
    (nombre) => {
      expect(() => crearSvgCartel(eventoDePrueba({ nombre }))).toThrow(
        'tipografías',
      );
    },
  );
});

describe('obtenerCartel', () => {
  const dibujar = vi.spyOn(dibujo, 'dibujarPng');

  beforeEach(() => {
    dibujar.mockReset();
    dibujar.mockImplementation(async () => Buffer.from('png'));
  });

  afterAll(() => dibujar.mockRestore());

  it('dibuja una sola vez el mismo evento, aunque se pida a la vez', async () => {
    const evento = eventoDePrueba({ id: 1000 });
    await Promise.all([obtenerCartel(evento), obtenerCartel({ ...evento })]);
    await obtenerCartel(evento);
    expect(dibujar).toHaveBeenCalledExactlyOnceWith(expect.any(String), 1200);
  });

  it('vuelve a dibujar si cambia el contenido', async () => {
    await obtenerCartel(eventoDePrueba({ id: 1001 }));
    await obtenerCartel(eventoDePrueba({ id: 1001, lugar: 'Otro, Puebla' }));
    expect(dibujar).toHaveBeenCalledTimes(2);
  });

  it('no guarda los errores', async () => {
    const evento = eventoDePrueba({ id: 1002 });
    dibujar.mockRejectedValueOnce(new Error('sin memoria'));
    await expect(obtenerCartel(evento)).rejects.toThrow('sin memoria');
    await expect(obtenerCartel(evento)).resolves.toMatchObject({ ancho: 600 });
  });

  it('al llegar al límite olvida el que lleva más tiempo sin usarse', async () => {
    const pedir = (n: number) =>
      obtenerCartel(eventoDePrueba({ id: 2000 + n }));
    for (let n = 0; n < LIMITE_CARTELES; n++) await pedir(n);
    await pedir(0);
    await pedir(LIMITE_CARTELES);
    dibujar.mockClear();
    await pedir(0);
    expect(dibujar).not.toHaveBeenCalled();
    await pedir(1);
    expect(dibujar).toHaveBeenCalledTimes(1);
  });
});
