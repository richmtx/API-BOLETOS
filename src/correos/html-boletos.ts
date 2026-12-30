import { PARED, TINTAS } from './cartel/colores.js';
import type { Tinta } from './cartel/diseno-cartel.js';
import type { FechaCartel } from './cartel/fecha-cartel.js';
import {
  ALTO_ORILLA,
  ALTO_TROQUEL,
  ANCHO_BOLETO,
  LINEA,
} from './cartel/orillas-boleto.js';
import { elegirLetra } from './cartel/tintas.js';
import { escaparHtml } from './escapar-html.js';

export const LADO_QR = 264;

export interface OrillasCid {
  arriba: string;
  troquel: string;
  abajo: string;
}

export interface BoletoImpreso {
  numero: number;
  /** "Boleto 1 de 3" */
  titulo: string;
  codigo: string;
  tinta: Tinta;
  cid: string;
}

export interface DatosCorreo {
  comprador: string;
  evento: string;
  fecha: FechaCartel;
  recinto: string;
  ciudad: string;
  detalles: [string, string][];
  /** Sin la moneda: "$1,500.50" */
  total: string;
  indicacion: string;
  enlace: string;
  panel: Tinta;
  /** null si no se pudo dibujar: el encabezado se arma con color y texto */
  cartel: { cid: string; ancho: number; alto: number } | null;
  /** Vacío si no se pudieron dibujar: los boletos quedan rectos */
  orillas: Map<Tinta, OrillasCid>;
  boletos: BoletoImpreso[];
}

// Un correo no puede traer sus tipografías. Después de League Gothic van las
// condensadas pesadas de cada sistema: iPhone y Mac, Windows y Android.
const LETRA_CARTEL =
  "'League Gothic','HelveticaNeue-CondensedBlack','AvenirNextCondensed-Heavy',Haettenschweiler,Impact,'Arial Narrow',sans-serif-condensed,sans-serif";
const LETRA_DATOS = "Archivo,'Helvetica Neue',Helvetica,Arial,sans-serif";

const { negro: NEGRO, papel: PAPEL } = TINTAS;
const TABLA =
  'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';

const cartel = (px: number, renglon = px) =>
  `font-family:${LETRA_CARTEL};font-size:${px}px;line-height:${renglon}px;font-weight:400;letter-spacing:0.4px;text-transform:uppercase;`;
const datos = (px: number, renglon: number, peso = 400) =>
  `font-family:${LETRA_DATOS};font-size:${px}px;line-height:${renglon}px;font-weight:${peso};`;
const fondo = (color: string) =>
  `bgcolor="${color}" style="background-color:${color};`;

/**
 * Un borde hecho con relleno. Outlook dibuja los de CSS por fuera de la celda y
 * deja una rendija clara.
 */
const abrirMarco = (color: string, grosor: string) =>
  `<tr><td ${fondo(color)}padding:${grosor};"><table ${TABLA} style="table-layout:fixed;">`;
const CERRAR_MARCO = '</table></td></tr>';

export function crearHtml(correo: DatosCorreo): string {
  const evento = escaparHtml(correo.evento);
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Tus boletos para ${evento}</title>
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (prefers-color-scheme:dark){
.pared{background-color:${NEGRO}!important}
.sobre-pared,.sobre-pared a{color:${PAPEL}!important}
}
</style>
</head>
<body class="pared" style="margin:0;padding:0;background-color:${PARED};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escaparHtml(`${correo.fecha.larga}, ${correo.fecha.hora}. ${correo.recinto}`)}</div>
<table ${TABLA} class="pared" ${fondo(PARED)}">
<tr><td align="center" style="padding:20px 12px 32px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${TABLA} style="width:100%;max-width:600px;table-layout:fixed;">
${crearEncabezado(correo, evento)}
${crearResumen(correo, evento)}
<tr><td align="center" class="sobre-pared" style="padding:36px 12px 20px;color:${NEGRO};">
<h2 style="margin:0;${cartel(36, 38)}">${correo.boletos.length === 1 ? 'Tu boleto' : 'Tus boletos'}</h2>
<p style="margin:8px 0 0;${datos(16, 24)}">${correo.indicacion}</p>
</td></tr>
${correo.boletos.map((boleto) => crearBoleto(boleto, correo, evento)).join('\n')}
<tr><td align="center" class="sobre-pared" style="padding:16px 12px 0;color:${NEGRO};${datos(14, 21)}">
<strong>Boletera</strong> es un proyecto de demostración y tu pago fue de prueba: no se hizo ningún cargo.
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

function crearEncabezado(
  { cartel: imagen, fecha, ciudad, panel }: DatosCorreo,
  evento: string,
): string {
  const cuando = escaparHtml(`${fecha.larga}, ${fecha.hora}`);
  if (imagen) {
    const donde = ciudad ? `, en ${escaparHtml(ciudad)}` : '';
    return `<tr><td class="sobre-pared" style="padding:0;color:${NEGRO};">
<img src="cid:${imagen.cid}" width="${imagen.ancho}" height="${imagen.alto}" alt="Cartel de ${evento}: ${cuando}${donde}" style="display:block;width:100%;max-width:${imagen.ancho}px;height:auto;border:0;${cartel(34, 40)}">
</td></tr>`;
  }
  const letra = TINTAS[elegirLetra(panel)];
  return `${abrirMarco(PAPEL, '12px')}<tr><td ${fondo(TINTAS[panel])}padding:32px 24px 24px;color:${letra};">
<p style="margin:0 0 24px;${cartel(52, 52)}word-break:break-word;">${evento}</p>
<p style="margin:0;${datos(16, 24, 700)}">${cuando}${ciudad ? `<br>${escaparHtml(ciudad)}` : ''}</p>
</td></tr>${CERRAR_MARCO}`;
}

function crearResumen(correo: DatosCorreo, evento: string): string {
  const raya = `border-top:3px solid ${NEGRO};`;
  const filas = correo.detalles
    .map(
      ([nombre, valor]) =>
        `<tr><td width="92" valign="top" style="width:92px;${raya}padding:10px 12px 10px 0;${datos(16, 24, 700)}">${nombre}</td><td valign="top" style="${raya}padding:10px 0;${datos(16, 24)}word-break:break-word;">${escaparHtml(valor)}</td></tr>`,
    )
    .join('\n');
  const enlace = escaparHtml(correo.enlace);
  return `<tr><td height="12" style="height:12px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td ${fondo(PAPEL)}padding:32px 24px;color:${NEGRO};">
<h1 style="margin:0;${cartel(52, 52)}">Pago confirmado</h1>
<p style="margin:12px 0 24px;${datos(18, 27)}word-break:break-word;">¡Nos vemos ahí, ${escaparHtml(correo.comprador)}! ${correo.boletos.length === 1 ? 'Este es tu boleto' : 'Estos son tus boletos'} para <strong>${evento}</strong>.</p>
<table ${TABLA}>
${filas}
<tr><td valign="middle" style="${raya}padding:12px 12px 12px 0;${datos(16, 24, 700)}">Total</td><td valign="middle" style="${raya}padding:12px 0;${cartel(38, 40)}white-space:nowrap;">${escaparHtml(correo.total)} <span style="${datos(14, 40, 700)}">MXN</span></td></tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr><td align="center" ${fondo(NEGRO)}mso-padding-alt:8px 32px 18px;"><a href="${enlace}" style="display:inline-block;padding:16px 32px;${cartel(28, 30)}color:${PAPEL};text-decoration:none;">Ver mis boletos</a></td></tr></table>
<p style="margin:16px 0 0;${datos(14, 21)}word-break:break-all;">O copia este enlace: <a href="${enlace}" style="color:${NEGRO};text-decoration:underline;">${enlace}</a></p>
</td></tr>`;
}

/** Un boleto parado, como el del sitio: cuerpo con el QR, troquel y talón. */
function crearBoleto(
  { numero, titulo, codigo, tinta, cid }: BoletoImpreso,
  { fecha, orillas, boletos: { length: total } }: DatosCorreo,
  evento: string,
): string {
  const color = TINTAS[tinta];
  const letra = TINTAS[elegirLetra(tinta)];
  const recorte = orillas.get(tinta);
  const orilla = (parte: keyof OrillasCid, alto: number) =>
    recorte
      ? `<tr><td height="${alto}" style="height:${alto}px;padding:0;font-size:0;line-height:0;"><img src="cid:${recorte[parte]}" width="${ANCHO_BOLETO}" height="${alto}" alt="" style="display:block;width:100%;height:${alto}px;border:0;"></td></tr>\n`
      : '';
  // Sin imágenes de recorte, el boleto es un rectángulo con el troquel punteado.
  const [tapa, base] = recorte ? [0, 0] : [LINEA, LINEA];
  const troquel = recorte ? '' : `border-top:${LINEA}px dashed ${letra};`;

  return `<tr><td align="center" style="padding:0 0 28px;">
<!--[if mso]><table role="presentation" width="${ANCHO_BOLETO}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${TABLA} style="width:100%;max-width:${ANCHO_BOLETO}px;table-layout:fixed;">
${orilla('arriba', ALTO_ORILLA)}${abrirMarco(NEGRO, `${tapa}px ${LINEA}px 0`)}<tr><td align="center" ${fondo(color)}padding:10px 13px 12px;color:${letra};">
<p style="margin:0;${cartel(26, 28)}word-break:break-word;">${evento}</p>
<p style="margin:4px 0 14px;${datos(14, 20, 700)}">${escaparHtml(`${fecha.diaSemana} ${fecha.dia} ${fecha.mes} ${fecha.anio}, ${fecha.hora}`)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" ${fondo('#ffffff')}padding:0 0 14px;color:#000000;">
<img src="cid:${cid}" width="${LADO_QR}" height="${LADO_QR}" alt="Código QR del ${titulo.toLowerCase()}" style="display:block;width:100%;max-width:${LADO_QR}px;height:auto;border:0;background-color:#ffffff;${datos(16, 24)}">
<p style="margin:0;padding:0 8px;${datos(19, 24, 700)}color:#000000;white-space:nowrap;">${escaparHtml(codigo)}</p>
</td></tr></table>
</td></tr>${CERRAR_MARCO}
${orilla('troquel', ALTO_TROQUEL)}${abrirMarco(NEGRO, `0 ${LINEA}px ${base}px`)}<tr><td align="center" ${fondo(color)}${troquel}padding:0 13px 4px;color:${letra};${cartel(40, 84)}white-space:nowrap;">Boleto <span style="font-size:88px;">${numero}</span> de ${total}</td></tr>${CERRAR_MARCO}
${orilla('abajo', ALTO_ORILLA)}</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>`;
}
