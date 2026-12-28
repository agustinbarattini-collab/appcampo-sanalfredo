import { APP_CONFIG } from "./config.js";

// Clave de sincronización. No va en el código (el repositorio es público): cada
// usuario la ingresa una sola vez y queda guardada en su dispositivo. La clave
// válida se define en las Propiedades del script de la planilla (ver Claves.gs).
//
// Se puede ingresar de dos formas:
//  - escribiéndola en el cartel que aparece al abrir la app, o
//  - abriendo un link que termina en "#clave=LA-CLAVE" (se borra de la barra al usarlo).
//
// Todas las apps comparten dominio (github.io), así que se guarda por empresa.
const CLAVE_STORAGE_KEY = `appcampo_clave_${APP_CONFIG.empresaId}`;

let rechazada = false;
let alGuardar = null;

class ClaveError extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = "ClaveError";
  }
}

function obtenerClave() {
  return localStorage.getItem(CLAVE_STORAGE_KEY) || "";
}

function guardarClave(clave) {
  localStorage.setItem(CLAVE_STORAGE_KEY, clave);
  rechazada = false;
}

function faltaClave() {
  return Boolean(APP_CONFIG.sheetsWebAppUrl) && (rechazada || !obtenerClave());
}

// Devuelve la clave o corta la llamada. Al ser un error (y no una respuesta), la
// sincronización lo trata como falta de señal: lo pendiente queda para después.
function exigirClave() {
  if (!obtenerClave()) throw new ClaveError("falta ingresar la clave de la app");
  if (rechazada) throw new ClaveError("la clave de la app no es correcta");
  return obtenerClave();
}

// Se llama con cada respuesta de la planilla y la clave con la que se pidió.
function revisarRespuesta(data, claveUsada) {
  if (!data || data.ok || data.error !== "token inválido") return data;
  // Si mientras tanto se ingresó otra, el rechazo es de la clave vieja.
  if (claveUsada === obtenerClave()) {
    rechazada = true;
    mostrarPedidoDeClave();
  }
  throw new ClaveError("la clave de la app no es correcta");
}

function tomarClaveDelLink() {
  const m = location.hash.match(/^#clave=(.+)$/);
  if (!m) return false;
  let clave = m[1];
  try {
    clave = decodeURIComponent(clave);
  } catch {
    // Un "%" suelto: se usa tal cual vino.
  }
  history.replaceState(null, "", location.pathname + location.search);
  guardarClave(clave.trim());
  return true;
}

function mostrarPedidoDeClave() {
  if (document.getElementById("pedidoClave")) return;
  const fondo = document.createElement("div");
  fondo.id = "pedidoClave";
  fondo.style.cssText =
    "position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px";
  fondo.innerHTML = `
    <form style="background:#fff;color:#1c2a1e;border-radius:12px;padding:20px;width:100%;max-width:340px">
      <h2 style="margin:0 0 8px;font-size:1.1rem">${rechazada ? "La clave no es correcta" : "Ingresá la clave"}</h2>
      <p style="margin:0 0 12px;font-size:.9rem">Se pide una sola vez en este dispositivo. Mientras tanto podés seguir cargando: no se pierde nada, queda pendiente de sincronizar.</p>
      <input name="clave" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Clave" aria-label="Clave"
        style="width:100%;padding:12px;font-size:16px;border:1px solid #b9c4bb;border-radius:8px" />
      <div style="display:flex;gap:8px;margin-top:14px">
        <button type="button" data-cerrar style="flex:1;padding:12px;border:1px solid #b9c4bb;border-radius:8px;background:#fff;color:#1c2a1e;font-size:1rem">Ahora no</button>
        <button type="submit" style="flex:1;padding:12px;border:0;border-radius:8px;background:var(--color-primario);color:#fff;font-size:1rem">Guardar</button>
      </div>
    </form>`;
  fondo.querySelector("[data-cerrar]").addEventListener("click", () => fondo.remove());
  fondo.querySelector("form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const clave = ev.target.elements.clave.value.trim();
    if (!clave) return;
    guardarClave(clave);
    fondo.remove();
    if (alGuardar) alGuardar();
  });
  document.body.appendChild(fondo);
}

function iniciarClave(callback) {
  alGuardar = callback;
  const estado = document.getElementById("syncStatus");
  if (estado) {
    estado.addEventListener("click", () => {
      if (faltaClave()) mostrarPedidoDeClave();
    });
  }
  if (faltaClave()) mostrarPedidoDeClave();
}

// Antes de que arranque la navegación, que también usa el "#" de la dirección.
tomarClaveDelLink();
window.addEventListener("hashchange", () => {
  if (!tomarClaveDelLink()) return;
  document.getElementById("pedidoClave")?.remove();
  if (alGuardar) alGuardar();
});

export { exigirClave, revisarRespuesta, faltaClave, iniciarClave };
