import { Logger } from '@nestjs/common';
import type { Orden } from '../ordenes/orden.entity.js';
import { escaparHtml } from './escapar-html.js';
import { crearCorreoBoletos } from './plantilla-boletos.js';

const URL_FRONTEND = 'https://boletera.test';
const ordenId = '11111111-1111-4111-8111-111111111111';
const enlace = `${URL_FRONTEND}/ordenes/${ordenId}`;

const ordenDePrueba = (
  evento: Partial<Orden['evento']> = {},
  cambios: Partial<Orden> = {},
): Orden =>
  ({
    id: ordenId,
    nombreComprador: 'Ana Prueba',
    totalCentavos: 150050,
    evento: {
      id: 4,
      nombre: 'Concierto de prueba',
      descripcion: 'Una noche de rock',
      lugar: 'Auditorio Nacional, Ciudad de México',
      // En UTC ya es 16 de marzo; en Ciudad de México todavía es 15.
      fecha: new Date('2027-03-16T02:30:00Z'),
      ...evento,
    },
    ...cambios,
  }) as Orden;

const crearBoletos = (cantidad: number) =>
  Array.from({ length: cantidad }, (_, i) => ({
    numero: i + 1,
    codigo: `BOL-AAAA-BBBB-${1000 + i}`,
  }));

const crear = (orden: Orden, cantidad: number) =>
  crearCorreoBoletos(orden, crearBoletos(cantidad), URL_FRONTEND);

describe('escaparHtml', () => {
  it('escapa los caracteres especiales de HTML', () => {
    expect(escaparHtml(`<a href="x" id='y'>&amp;</a>`)).toBe(
      '&lt;a href=&quot;x&quot; id=&#39;y&#39;&gt;&amp;amp;&lt;/a&gt;',
    );
  });
});

describe('crearCorreoBoletos', () => {
  let aviso: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    aviso = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock('./cartel/dibujar-png.js');
  });

  it('incluye los datos de la orden en HTML y en texto plano', async () => {
    const correo = await crear(ordenDePrueba(), 2);
    expect(correo.subject).toBe('Tus boletos para Concierto de prueba');
    // Sin etiquetas: lo que se lee aunque las imágenes estén bloqueadas.
    const leido = (correo.html as string)
      .replace(/<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>/g, '')
      .replace(/\s+/g, ' ');
    for (const contenido of [leido, correo.text]) {
      for (const dato of [
        'Ana Prueba',
        'Concierto de prueba',
        'Lunes, 15 de marzo de 2027',
        '20:30\u00a0h (hora de Ciudad de México)'.replace(
          '\u00a0',
          contenido === leido ? ' ' : '\u00a0',
        ),
        'Auditorio Nacional',
        'Ciudad de México',
        '2 boletos',
        '$1,500.50 MXN',
        'Boleto 1 de 2',
        'Boleto 2 de 2',
        'BOL-AAAA-BBBB-1000',
        'BOL-AAAA-BBBB-1001',
        enlace,
        'proyecto de demostración',
        'pago fue de prueba',
      ]) {
        expect(contenido).toContain(dato);
      }
    }
    expect(correo.html).toContain(`href="${enlace}"`);
    expect(aviso).not.toHaveBeenCalled();
  });

  it('adjunta en línea el cartel, las orillas y un QR distinto por boleto', async () => {
    const { html, attachments = [] } = await crear(ordenDePrueba(), 3);
    // 1 cartel, 3 QR y 3 orillas por cada una de las 2 tintas de este cartel.
    expect(attachments).toHaveLength(10);
    for (const adjunto of attachments) {
      expect(html).toContain(`src="cid:${adjunto.cid}"`);
      expect(adjunto.contentDisposition).toBe('inline');
      expect((adjunto.content as Buffer).subarray(1, 4).toString()).toBe('PNG');
    }
    const cids = attachments.map(({ cid }) => cid);
    expect(new Set(cids).size).toBe(cids.length);
    for (const [, cid] of (html as string).matchAll(/src="cid:([^"]+)"/g)) {
      expect(cids).toContain(cid);
    }
    const [uno, dos] = attachments.filter(({ cid }) =>
      String(cid).startsWith('boleto-'),
    );
    expect(uno.content).not.toEqual(dos.content);
    expect(html).toMatch(/alt="Cartel de Concierto de prueba: lunes, 15 de/);
  });

  it('usa solo HTML que entienden los clientes de correo', async () => {
    const { html } = await crear(ordenDePrueba(), 3);
    expect(html).not.toMatch(
      /<script|<svg|data:|display:\s*(flex|grid)|position:|<link/i,
    );
  });

  it('con 10 boletos y el nombre más largo no rebasa los límites de Gmail', async () => {
    const { html, attachments = [] } = await crear(
      ordenDePrueba({ nombre: `Festival ${"'".repeat(141)}` }),
      10,
    );
    expect(Buffer.byteLength(html as string)).toBeLessThan(90 * 1024);
    const peso = attachments.reduce(
      (suma, { content }) => suma + (content as Buffer).length,
      0,
    );
    expect(peso).toBeLessThan(600 * 1024);
  });

  it('escapa en el HTML todo lo que viene de la base de datos', async () => {
    const { html } = await crearCorreoBoletos(
      ordenDePrueba(
        {
          nombre: '<img src=x onerror="alert(2)">',
          lugar: '</td><a href="http://malo.test">aquí</a>, <i>Puebla</i>',
        },
        { nombreComprador: '<script>alert(1)</script>' },
      ),
      [{ numero: 1, codigo: '<b>código</b>' }],
      URL_FRONTEND,
    );
    expect(html).not.toMatch(/<script|<img src=x|<a href="http:|<b>|<i>/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(2)&quot;&gt;');
    expect(html).toContain('&lt;a href=&quot;http://malo.test&quot;&gt;');
    expect(html).toContain('&lt;b&gt;código&lt;/b&gt;');
  });

  it('si falla el dibujo, el correo sale con encabezado de color y texto', async () => {
    // Módulos nuevos, para que no haya nada en memoria de otra prueba.
    vi.resetModules();
    vi.doMock('./cartel/dibujar-png.js', () => ({
      dibujarPng: () => Promise.reject(new Error('sin binario')),
    }));
    const nuevo = await import('./plantilla-boletos.js');
    const { html, attachments = [] } = await nuevo.crearCorreoBoletos(
      ordenDePrueba({ nombre: 'Boleros a medianoche' }),
      crearBoletos(3),
      URL_FRONTEND,
    );
    expect(attachments.map(({ filename }) => filename)).toEqual([
      'boleto-1.png',
      'boleto-2.png',
      'boleto-3.png',
    ]);
    expect(html).not.toContain('cid:cartel');
    expect(html).not.toContain('cid:orilla');
    expect(html).toContain('>Boleros a medianoche</p>');
    expect(aviso).toHaveBeenCalledWith(
      expect.stringMatching(/dibujar el cartel.*sin binario/),
    );
  });

  it('con letras que el cartel no puede dibujar, también sale', async () => {
    const { html, attachments = [] } = await crear(
      ordenDePrueba({ nombre: '東京の夜' }),
      1,
    );
    expect(attachments.some(({ filename }) => filename === 'cartel.png')).toBe(
      false,
    );
    expect(html).toContain('東京の夜');
  });
});
