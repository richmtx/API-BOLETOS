import type { SendMailOptions } from 'nodemailer';
import QRCode from 'qrcode';
import type { Boleto } from '../boletos/boleto.entity.js';
import type { Orden } from '../ordenes/orden.entity.js';

const FUENTE = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const FUENTE_CODIGO = "Consolas,Menlo,'Courier New',monospace";

const COLOR = {
  marino: '#0F172A',
  verde: '#16A34A',
  verdeTexto: '#15803D',
  texto: '#0F172A',
  textoSuave: '#475569',
  fondo: '#F1F5F9',
  blanco: '#FFFFFF',
  borde: '#CBD5E1',
};

const LADO_QR = 200;

const formatoFecha = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const formatoHora = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const formatoPesos = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
});

export function escaparHtml(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

type Contenido = Pick<
  SendMailOptions,
  'subject' | 'html' | 'text' | 'attachments'
>;

export async function crearCorreoBoletos(
  orden: Orden,
  boletos: Boleto[],
): Promise<Contenido> {
  const { evento } = orden;
  const total = boletos.length;
  const tarjetas = boletos.map((boleto, indice) => ({
    titulo: `Boleto ${indice + 1} de ${total}`,
    codigo: boleto.codigo,
    archivo: `boleto-${indice + 1}.png`,
    cid: `boleto-${indice + 1}-${orden.id}@boletera.local`,
  }));
  const detalles: [string, string][] = [
    ['Fecha', formatoFecha.format(evento.fecha)],
    ['Hora', `${formatoHora.format(evento.fecha)} (Ciudad de México)`],
    ['Lugar', evento.lugar],
    ['Cantidad', total === 1 ? '1 boleto' : `${total} boletos`],
    ['Total', `${formatoPesos.format(orden.totalCentavos / 100)} MXN`],
  ];
  const indicacion =
    total === 1
      ? 'Presenta el código QR en la entrada. No lo compartas: es tu acceso al evento.'
      : 'Cada persona debe presentar un código QR distinto en la entrada. No los compartas con nadie más.';

  return {
    subject: `Tus boletos para ${evento.nombre}`,
    text: [
      `Hola, ${orden.nombreComprador}:`,
      `Tu pago está confirmado. Estos son tus boletos para ${evento.nombre}.`,
      detalles.map(([nombre, valor]) => `${nombre}: ${valor}`).join('\n'),
      tarjetas.map(({ titulo, codigo }) => `${titulo}: ${codigo}`).join('\n'),
      indicacion,
      'Boletera',
    ].join('\n\n'),
    html: crearHtml(
      orden.nombreComprador,
      evento.nombre,
      detalles,
      tarjetas,
      indicacion,
    ),
    attachments: await Promise.all(
      tarjetas.map(async ({ codigo, archivo, cid }) => ({
        filename: archivo,
        cid,
        contentType: 'image/png',
        contentDisposition: 'inline' as const,
        // El margen blanco va dentro de la imagen: así el QR se puede leer
        // aunque el cliente de correo oscurezca el fondo.
        content: await QRCode.toBuffer(codigo, {
          errorCorrectionLevel: 'M',
          margin: 4,
          width: LADO_QR * 2,
          color: { dark: '#000000', light: '#FFFFFF' },
        }),
      })),
    ),
  };
}

function crearHtml(
  nombreComprador: string,
  nombreEvento: string,
  detalles: [string, string][],
  tarjetas: { titulo: string; codigo: string; cid: string }[],
  indicacion: string,
): string {
  const comprador = escaparHtml(nombreComprador);
  const evento = escaparHtml(nombreEvento);

  const filas = detalles
    .map(
      ([nombre, valor]) => `
                <tr>
                  <td width="88" valign="top" style="width:88px;padding:6px 12px 6px 0;font-family:${FUENTE};font-size:14px;line-height:24px;color:${COLOR.textoSuave};">${nombre}</td>
                  <td valign="top" style="padding:6px 0;font-family:${FUENTE};font-size:16px;line-height:24px;font-weight:600;color:${COLOR.texto};word-break:break-word;">${escaparHtml(valor)}</td>
                </tr>`,
    )
    .join('');

  const boletos = tarjetas
    .map(
      ({ titulo, codigo, cid }) => `
          <tr>
            <td style="padding:0 0 16px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.blanco}" style="background-color:${COLOR.blanco};border:1px solid ${COLOR.borde};border-top:4px solid ${COLOR.verde};border-radius:8px;border-collapse:separate;">
                <tr>
                  <td align="center" style="padding:20px 20px 16px;border-bottom:2px dashed ${COLOR.borde};">
                    <h2 style="margin:0;font-family:${FUENTE};font-size:20px;line-height:28px;font-weight:700;color:${COLOR.texto};">${titulo}</h2>
                    <p style="margin:4px 0 0;font-family:${FUENTE};font-size:14px;line-height:20px;color:${COLOR.textoSuave};word-break:break-word;">${evento}</p>
                  </td>
                </tr>
                <tr>
                  <td align="center" bgcolor="#FFFFFF" style="padding:16px 20px 24px;background-color:#FFFFFF;border-radius:0 0 8px 8px;">
                    <img src="cid:${cid}" width="${LADO_QR}" height="${LADO_QR}" alt="Código QR del ${titulo.toLowerCase()}" style="display:block;width:${LADO_QR}px;height:${LADO_QR}px;border:0;background-color:#FFFFFF;">
                    <p style="margin:8px 0 0;font-family:${FUENTE_CODIGO};font-size:18px;line-height:28px;font-weight:700;color:${COLOR.texto};white-space:nowrap;">${escaparHtml(codigo)}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>Tus boletos para ${evento}</title>
</head>
<body style="margin:0;padding:0;background-color:${COLOR.fondo};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.fondo}" style="background-color:${COLOR.fondo};">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
          <tr>
            <td bgcolor="${COLOR.marino}" style="padding:24px;background-color:${COLOR.marino};border-radius:8px 8px 0 0;">
              <p style="margin:0 0 16px;font-family:${FUENTE};font-size:16px;line-height:24px;font-weight:700;color:${COLOR.blanco};">Boletera</p>
              <h1 style="margin:0;font-family:${FUENTE};font-size:28px;line-height:36px;font-weight:700;color:${COLOR.blanco};word-break:break-word;">${evento}</h1>
            </td>
          </tr>
          <tr>
            <td bgcolor="${COLOR.blanco}" style="padding:24px;background-color:${COLOR.blanco};border-radius:0 0 8px 8px;">
              <p style="margin:0 0 8px;font-family:${FUENTE};font-size:18px;line-height:28px;font-weight:700;color:${COLOR.texto};word-break:break-word;">Hola, ${comprador}:</p>
              <p style="margin:0 0 16px;font-family:${FUENTE};font-size:16px;line-height:24px;color:${COLOR.texto};"><strong style="color:${COLOR.verdeTexto};">Tu pago está confirmado.</strong> Aquí están tus boletos.</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${filas}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 8px 16px;font-family:${FUENTE};font-size:16px;line-height:24px;color:${COLOR.texto};">${indicacion}</td>
          </tr>${boletos}
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}
