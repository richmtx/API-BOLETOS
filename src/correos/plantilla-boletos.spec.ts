import type { Boleto } from '../boletos/boleto.entity.js';
import type { Orden } from '../ordenes/orden.entity.js';
import { crearCorreoBoletos, escaparHtml } from './plantilla-boletos.js';

const ordenDePrueba = (cambios: Partial<Orden> = {}): Orden =>
  ({
    id: '11111111-1111-4111-8111-111111111111',
    nombreComprador: 'Ana Prueba',
    totalCentavos: 150050,
    evento: {
      nombre: 'Concierto de prueba',
      lugar: 'Auditorio Nacional',
      // En UTC ya es 16 de marzo; en Ciudad de México todavía es 15.
      fecha: new Date('2027-03-16T02:30:00Z'),
    },
    ...cambios,
  }) as Orden;

const boletos = [
  { codigo: 'BOL-AAAA-BBBB-CCCC' },
  { codigo: 'BOL-DDDD-EEEE-FFFF' },
] as Boleto[];

describe('escaparHtml', () => {
  it('escapa los caracteres especiales de HTML', () => {
    expect(escaparHtml(`<a href="x" id='y'>&amp;</a>`)).toBe(
      '&lt;a href=&quot;x&quot; id=&#39;y&#39;&gt;&amp;amp;&lt;/a&gt;',
    );
  });
});

describe('crearCorreoBoletos', () => {
  it('incluye los datos de la orden en HTML y en texto plano', async () => {
    const correo = await crearCorreoBoletos(ordenDePrueba(), boletos);
    expect(correo.subject).toBe('Tus boletos para Concierto de prueba');
    for (const contenido of [correo.html, correo.text]) {
      for (const dato of [
        'Hola, Ana Prueba:',
        'Concierto de prueba',
        'lunes, 15 de marzo de 2027',
        '8:30',
        'Auditorio Nacional',
        '2 boletos',
        '$1,500.50 MXN',
        'Boleto 1 de 2',
        'Boleto 2 de 2',
        'BOL-AAAA-BBBB-CCCC',
        'BOL-DDDD-EEEE-FFFF',
      ]) {
        expect(contenido).toContain(dato);
      }
    }
  });

  it('adjunta en línea un QR distinto por boleto, sin data URI', async () => {
    const { html, attachments } = await crearCorreoBoletos(
      ordenDePrueba(),
      boletos,
    );
    expect(html).not.toContain('data:');
    expect(attachments).toHaveLength(2);
    for (const adjunto of attachments ?? []) {
      expect(html).toContain(`src="cid:${adjunto.cid}"`);
      expect(adjunto.contentDisposition).toBe('inline');
      expect((adjunto.content as Buffer).subarray(1, 4).toString()).toBe('PNG');
    }
    expect(attachments?.[0].content).not.toEqual(attachments?.[1].content);
  });

  it('escapa en el HTML todo lo que viene de la base de datos', async () => {
    const orden = ordenDePrueba({
      nombreComprador: '<script>alert(1)</script>',
    });
    orden.evento.nombre = '<img src=x onerror="alert(2)">';
    orden.evento.lugar = '</td><a href="http://malo.test">aquí</a>';
    const { html } = await crearCorreoBoletos(orden, [
      { codigo: '<b>código</b>' } as Boleto,
    ]);
    expect(html).not.toMatch(/<script|<img src=x|<a |<b>/);
    expect(html).toContain('Hola, &lt;script&gt;alert(1)&lt;/script&gt;:');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(2)&quot;&gt;');
    expect(html).toContain('&lt;a href=&quot;http://malo.test&quot;&gt;');
    expect(html).toContain('&lt;b&gt;código&lt;/b&gt;');
  });
});
