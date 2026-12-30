// Copiado de boletera-web/src/app/utilidades/lugar.ts. Si allá cambia el dibujo, hay que
// traer el cambio y actualizar valores-boletera-web.json.
function partes(lugar: string): string[] {
  return lugar.split(',').map((parte) => parte.trim());
}

export function obtenerRecinto(lugar: string): string {
  return partes(lugar)[0] ?? '';
}

/** La ciudad es el segundo dato de "lugar". Devuelve '' si no viene. */
export function obtenerCiudad(lugar: string): string {
  return partes(lugar)[1] ?? '';
}
