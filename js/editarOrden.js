import { dbGetAll, dbPut } from "./db.js";
import { puedeEditarZonas } from "./zonaOrden.js";
import { subirProductosPendientes } from "./sync.js";
import { toast, parseNumero } from "./ui.js";
import { APP_CONFIG } from "./config.js";

// Editar los productos y dosis de una orden de trabajo desde la app.
//
// Se usa en Órdenes → Pendientes y solo en el modo edición (5 toques sobre el título
// "Órdenes de Trabajo", el mismo de las zonas y de Reasignar). Se guarda en este celular
// al instante y se sube a la planilla aparte (accion editarProductosOrden): mientras no se
// confirma queda "productosPendiente". Los demás celulares lo toman en su próxima
// sincronización. Una orden que ya tiene aplicaciones cargadas NO se puede editar: cambiaría
// contra qué se compara lo ya aplicado.

const MAX_PRODUCTOS = APP_CONFIG.maxProductos || 6;

function fmt(n) {
  return String(n).replace(".", ",");
}

async function guardarLocal(orden, productos) {
  const todas = await dbGetAll("ordenesTrabajo");
  const rec = todas.find((x) => x.id === orden.id);
  if (!rec) throw new Error("No se encontró la orden en este celular.");
  // Si ya había un cambio sin subir, "anterior" sigue siendo lo que la planilla conoce.
  if (!rec.productosPendiente) rec.productosAnterior = rec.productosPlanificados || [];
  rec.productosPlanificados = productos;
  const igualAlOriginal = JSON.stringify(rec.productosAnterior) === JSON.stringify(productos);
  rec.productosPendiente = !igualAlOriginal;
  if (igualAlOriginal) rec.productosAnterior = undefined;
  rec.productosError = "";
  // "sincronizado" NO se toca: eso reenviaría la orden entera como fila nueva.
  await dbPut("ordenesTrabajo", rec);
  window.dispatchEvent(new Event("appcampo-sync-now"));
}

async function deshacerLocal(orden) {
  const todas = await dbGetAll("ordenesTrabajo");
  const rec = todas.find((x) => x.id === orden.id);
  if (!rec || !rec.productosAnterior) return;
  rec.productosPlanificados = rec.productosAnterior;
  rec.productosAnterior = undefined;
  rec.productosPendiente = false;
  rec.productosError = "";
  await dbPut("ordenesTrabajo", rec);
  window.dispatchEvent(new Event("appcampo-sync-now"));
}

async function aplicacionesDeLaOrden(orden) {
  const apps = await dbGetAll("aplicacionesFitosanitarios");
  return apps.filter((a) => a.ordenTrabajoId === orden.id).length;
}

// Dibuja el aviso de "falta subir" y, en modo edición, el botón para editar productos.
function montarEdicionEnOrden(contenedor, orden, insumos, onCambio) {
  const editable = puedeEditarZonas() && insumos.length > 0;
  let aviso = "";
  if (orden.productosPendiente) {
    aviso = `<div class="ro-aviso">⏳ Falta subir el cambio de productos a la planilla (se sube solo cuando haya señal).${
      orden.productosError ? ` Último intento: ${orden.productosError}` : ""
    }
      <button type="button" class="secondary" data-eo="subir">⬆ Subir ahora</button>
      <button type="button" class="secondary" data-eo="deshacer">Deshacer</button></div>`;
  }
  contenedor.innerHTML = `
    ${aviso}
    ${editable ? '<div class="eo-boton"><button type="button" class="secondary" data-eo="editar">✏️ Editar productos</button></div>' : ""}
  `;

  contenedor.querySelector('[data-eo="editar"]')?.addEventListener("click", async () => {
    const n = await aplicacionesDeLaOrden(orden);
    if (n > 0) {
      toast(`Esta orden ya tiene ${n} aplicación(es) cargada(s): no se puede editar.`, 5000);
      return;
    }
    abrirFormulario(contenedor, orden, insumos, onCambio);
  });

  contenedor.querySelector('[data-eo="deshacer"]')?.addEventListener("click", async () => {
    await deshacerLocal(orden);
    toast("Cambio deshecho.");
    if (onCambio) onCambio();
  });

  contenedor.querySelector('[data-eo="subir"]')?.addEventListener("click", async (e) => {
    const boton = e.currentTarget;
    boton.disabled = true;
    boton.textContent = "Subiendo…";
    try {
      const r = await subirProductosPendientes();
      if (r.ocupado) {
        toast("Ya se está subiendo, esperá unos segundos.", 3500);
      } else {
        const mio = r.resultados.find((x) => x.nombre === orden.nombre);
        if (mio && mio.ok) toast("✔ Cambio subido a la planilla", 3500);
        else toast("No se pudo subir: " + (mio ? mio.mensaje : "sin respuesta"), 6000);
      }
    } finally {
      window.dispatchEvent(new Event("appcampo-sync-now"));
      if (onCambio) onCambio();
    }
  });
}

function abrirFormulario(contenedor, orden, insumos, onCambio) {
  const catalogo = insumos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  // Estado del formulario: una fila por producto.
  let filas = (orden.productosPlanificados || []).map((p) => ({ productoId: p.productoId, dosis: fmt(p.dosisPorHa) }));
  if (filas.length === 0) filas = [{ productoId: "", dosis: "" }];

  const leerDom = () => {
    filas = [...contenedor.querySelectorAll(".eo-fila")].map((f) => ({
      productoId: f.querySelector(".eo-prod").value,
      dosis: f.querySelector(".eo-dosis").value,
    }));
  };
  const unidadDe = (id) => (catalogo.find((i) => i.id === id) || {}).unidad || "";

  const dibujar = () => {
    contenedor.innerHTML = `
      <div class="ro-form">
        <div class="muted" style="margin-bottom:4px;">Productos y dosis por hectárea (${orden.has} ha):</div>
        ${filas
          .map(
            (f, i) => `
          <div class="eo-fila">
            <select class="eo-prod" data-i="${i}">
              <option value="">Producto...</option>
              ${catalogo.map((c) => `<option value="${c.id}" ${c.id === f.productoId ? "selected" : ""}>${c.nombre}</option>`).join("")}
            </select>
            <input class="eo-dosis" inputmode="decimal" placeholder="Dosis/ha" value="${f.dosis}" />
            <span class="muted eo-unidad">${unidadDe(f.productoId) ? unidadDe(f.productoId) + "/ha" : ""}</span>
            <button type="button" class="secondary eo-quitar" data-i="${i}" title="Quitar">✕</button>
          </div>`
          )
          .join("")}
        ${filas.length < MAX_PRODUCTOS ? '<button type="button" class="secondary" data-eo="agregar">+ Agregar producto</button>' : ""}
        <div class="ro-botones" style="margin-top:8px;">
          <button type="button" data-eo="guardar">Guardar</button>
          <button type="button" class="secondary" data-eo="cancelar">Cancelar</button>
        </div>
      </div>`;
    contenedor.querySelectorAll(".eo-prod").forEach((sel) =>
      sel.addEventListener("change", () => {
        leerDom();
        dibujar();
      })
    );
    contenedor.querySelectorAll(".eo-quitar").forEach((b) =>
      b.addEventListener("click", () => {
        leerDom();
        filas.splice(Number(b.dataset.i), 1);
        if (filas.length === 0) filas = [{ productoId: "", dosis: "" }];
        dibujar();
      })
    );
    contenedor.querySelector('[data-eo="agregar"]')?.addEventListener("click", () => {
      leerDom();
      filas.push({ productoId: "", dosis: "" });
      dibujar();
    });
    contenedor.querySelector('[data-eo="cancelar"]').addEventListener("click", () => montarEdicionEnOrden(contenedor, orden, insumos, onCambio));
    contenedor.querySelector('[data-eo="guardar"]').addEventListener("click", async () => {
      leerDom();
      const vistos = new Set();
      const productos = [];
      for (const f of filas) {
        if (!f.productoId && !String(f.dosis).trim()) continue; // fila vacía: se ignora
        const insumo = catalogo.find((i) => i.id === f.productoId);
        if (!insumo) return toast("Elegí el producto en todas las filas.");
        const dosis = parseNumero(f.dosis);
        if (!(dosis > 0)) return toast(`Poné la dosis de ${insumo.nombre} (mayor a 0).`);
        if (vistos.has(insumo.id)) return toast(`${insumo.nombre} está repetido.`);
        vistos.add(insumo.id);
        productos.push({ productoId: insumo.id, productoNombre: insumo.nombre, unidad: insumo.unidad || "", dosisPorHa: dosis });
      }
      if (productos.length === 0) return toast("La orden tiene que llevar al menos un producto.");
      // Por si mientras tenías el formulario abierto se cargó una aplicación.
      const n = await aplicacionesDeLaOrden(orden);
      if (n > 0) return toast(`Esta orden ya tiene ${n} aplicación(es) cargada(s): no se puede editar.`, 5000);
      try {
        await guardarLocal(orden, productos);
      } catch (err) {
        return toast("No se pudo guardar: " + err.message, 5000);
      }
      toast("Productos guardados. Se suben a la planilla cuando haya señal.");
      if (onCambio) {
        onCambio();
        if (navigator.onLine) setTimeout(onCambio, 2500);
      }
    });
  };
  dibujar();
}

export { montarEdicionEnOrden };
