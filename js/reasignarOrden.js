import { dbGetAll, dbPut } from "./db.js";
import { puedeEditarZonas } from "./zonaOrden.js";
import { subirContratistasPendientes } from "./sync.js";
import { toast } from "./ui.js";

// Reasignar una orden de trabajo a otro contratista desde la app.
//
// Se usa en Órdenes → Pendientes y solo en el modo edición (el mismo de las zonas:
// 5 toques sobre el título "Órdenes de Trabajo"). El cambio se guarda en este celular al
// instante y se sube a la planilla aparte (accion reasignarContratistaOrden), igual que la
// zona: mientras no se confirma queda "contratistaPendiente". Los demás celulares lo toman
// en su próxima sincronización — a quien la tenía le desaparece y al nuevo contratista le aparece.
// Las aplicaciones que el contratista anterior ya cargó de esa orden no se tocan.

async function reasignarLocal(orden, nuevo) {
  const todas = await dbGetAll("ordenesTrabajo");
  const rec = todas.find((x) => x.id === orden.id);
  if (!rec) throw new Error("No se encontró la orden en este celular.");
  // Si ya había un cambio sin subir, "anterior" sigue siendo el que la planilla conoce.
  if (!rec.contratistaPendiente) {
    rec.contratistaAnterior = { id: rec.contratistaId, nombre: rec.contratistaNombre };
  }
  rec.contratistaId = nuevo.id;
  rec.contratistaNombre = nuevo.nombre;
  // Si vuelve al contratista que la planilla ya tenía, no hay nada que subir.
  const vuelveAlOriginal = rec.contratistaAnterior && rec.contratistaAnterior.id === nuevo.id;
  rec.contratistaPendiente = !vuelveAlOriginal;
  rec.contratistaError = "";
  if (vuelveAlOriginal) rec.contratistaAnterior = undefined;
  // "sincronizado" NO se toca: eso reenviaría la orden entera como fila nueva.
  await dbPut("ordenesTrabajo", rec);
  window.dispatchEvent(new Event("appcampo-sync-now"));
}

async function deshacerLocal(orden) {
  const todas = await dbGetAll("ordenesTrabajo");
  const rec = todas.find((x) => x.id === orden.id);
  if (!rec || !rec.contratistaAnterior) return;
  rec.contratistaId = rec.contratistaAnterior.id;
  rec.contratistaNombre = rec.contratistaAnterior.nombre;
  rec.contratistaAnterior = undefined;
  rec.contratistaPendiente = false;
  rec.contratistaError = "";
  await dbPut("ordenesTrabajo", rec);
  window.dispatchEvent(new Event("appcampo-sync-now"));
}

// Dibuja "Contratista: X" en la orden y, en modo edición, el botón Reasignar.
function montarContratistaEnOrden(contenedor, orden, contratistas, onCambio) {
  const nombre = orden.contratistaNombre || "sin contratista";
  const editable = puedeEditarZonas() && contratistas.length > 1;
  let aviso = "";
  if (orden.contratistaPendiente) {
    aviso = `<div class="ro-aviso">⏳ Falta subir el cambio de contratista a la planilla (se sube solo cuando haya señal).${
      orden.contratistaError ? ` Último intento: ${orden.contratistaError}` : ""
    }
      <button type="button" class="secondary" data-ro="subir">⬆ Subir ahora</button>
      <button type="button" class="secondary" data-ro="deshacer">Deshacer</button></div>`;
  }
  contenedor.innerHTML = `
    <div class="ro-fila">
      <span class="muted">Contratista: <strong>${nombre}</strong></span>
      ${editable ? '<button type="button" class="secondary" data-ro="reasignar">↔ Reasignar</button>' : ""}
    </div>
    ${aviso}
  `;

  contenedor.querySelector('[data-ro="reasignar"]')?.addEventListener("click", () => {
    const otros = contratistas
      .filter((c) => c.id !== orden.contratistaId)
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    contenedor.innerHTML = `
      <div class="ro-form">
        <label class="muted">Pasar la orden a:</label>
        <select data-ro="destino">
          <option value="">Seleccionar contratista...</option>
          ${otros.map((c) => `<option value="${c.id}">${c.nombre}</option>`).join("")}
        </select>
        <div class="ro-botones">
          <button type="button" data-ro="guardar">Reasignar</button>
          <button type="button" class="secondary" data-ro="cancelar">Cancelar</button>
        </div>
      </div>`;
    contenedor.querySelector('[data-ro="cancelar"]').addEventListener("click", () => montarContratistaEnOrden(contenedor, orden, contratistas, onCambio));
    contenedor.querySelector('[data-ro="guardar"]').addEventListener("click", async () => {
      const destino = otros.find((c) => c.id === contenedor.querySelector('[data-ro="destino"]').value);
      if (!destino) {
        toast("Elegí a qué contratista pasar la orden.");
        return;
      }
      const yaAplicados = (orden.lotes || []).filter((l) => l.aplicado).length;
      const nota = yaAplicados
        ? `\n\nOjo: ${yaAplicados} lote(s) ya figuran aplicados por ${nombre}; esas aplicaciones quedan a su nombre.`
        : "";
      if (!confirm(`¿Pasar la orden "${orden.nombre}" de ${nombre} a ${destino.nombre}?\n\nLe desaparece a ${nombre} y le aparece a ${destino.nombre}.${nota}`)) return;
      try {
        await reasignarLocal(orden, destino);
      } catch (err) {
        toast("No se pudo reasignar: " + err.message, 5000);
        return;
      }
      toast(`Orden pasada a ${destino.nombre}. Se sube a la planilla cuando haya señal.`);
      if (onCambio) onCambio();
      if (navigator.onLine) setTimeout(() => onCambio && onCambio(), 2500);
    });
  });

  contenedor.querySelector('[data-ro="deshacer"]')?.addEventListener("click", async () => {
    await deshacerLocal(orden);
    toast("Cambio deshecho.");
    if (onCambio) onCambio();
  });

  contenedor.querySelector('[data-ro="subir"]')?.addEventListener("click", async (e) => {
    const boton = e.currentTarget;
    boton.disabled = true;
    boton.textContent = "Subiendo…";
    try {
      const r = await subirContratistasPendientes();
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

export { montarContratistaEnOrden };
