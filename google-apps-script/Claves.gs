/**
 * Claves de acceso de la app. NO se escriben acá ni en ningún archivo: se cargan en
 * Configuración del proyecto (engranaje) → Propiedades de la secuencia de comandos.
 *
 *   CLAVE_APP       la clave vigente (mínimo 12 caracteres)
 *   CLAVE_ANTERIOR  opcional: la clave vieja, para que las apps que todavía no se
 *                   actualizaron sigan sincronizando. Borrarla al terminar el cambio.
 *
 * Los cambios en las propiedades rigen al instante, sin volver a implementar.
 */
const LARGO_MINIMO_CLAVE = 12;

function claveValida(token) {
  if (typeof token !== "string" || !token) return false;
  const p = PropertiesService.getScriptProperties();
  const vigente = p.getProperty("CLAVE_APP");
  if (vigente && vigente.length >= LARGO_MINIMO_CLAVE && token === vigente) return true;
  const anterior = p.getProperty("CLAVE_ANTERIOR");
  return Boolean(anterior) && token === anterior;
}
