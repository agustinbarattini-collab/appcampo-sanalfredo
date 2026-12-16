/**
 * Backend de sincronización para App de Campo.
 * Se pega en el editor de Apps Script de una Google Sheet (Extensiones → Apps Script)
 * y se despliega como Web App. Ver DUPLICAR.md para el paso a paso completo.
 */

// Reemplazar por un texto random propio (no hace falta recordarlo, solo copiarlo a config.js).
const SHARED_SECRET = "SAA2026";

// Nombre de la empresa: se usa para armar la carpeta de Drive donde se guardan
// las fotos (ver guardarFotoEnDrive), para que quede clara la separación entre
// empresas aunque varias usen la misma cuenta de Google.
const EMPRESA_NOMBRE = "San Alfredo";

// Opcional: ID de una carpeta de Drive YA EXISTENTE donde tiene que vivir
// "App de Campo - Fotos", en vez de crearse suelta en la raíz de Drive. Se
// saca del final de la URL de esa carpeta: drive.google.com/drive/folders/ESTE_ID
// Dejar en "" para que se cree en la raíz de Drive (comportamiento por defecto).
const CARPETA_DRIVE_PADRE_ID = "";

const SHEETS = {
  cargaGranos: {
    name: "Carga de Granos",
    // Reordenado el 2026-08-15 para que se lea de corrido: identificación,
    // campaña, origen 1 (tipo+nombre+kg), origen 2 (tipo+nombre+kg), total,
    // datos del viaje, y al final lo más técnico (gps, bruto/tara sin usar
    // en esta empresa, timestamps de sistema). Como esto reordena columnas
    // que ya tenían datos cargados, correr migrarOrdenColumnasCargaGranos()
    // UNA vez (ver más abajo) para reacomodar las filas existentes sin
    // perder nada — no alcanza con pegar este archivo y ya está.
    headers: [
      "id", "fecha", "campaniaNombre",
      "origenTipo", "origenNombre", "kgOrigen1",
      "origen2Tipo", "origen2Nombre", "kgOrigen2",
      "kgNeto",
      "cultivo", "ctg", "chofer", "patente", "corredorNombre", "humedad",
      "observaciones", "fotoUrl",
      "gpsLat", "gpsLng", "kgBrutos", "tara",
      "fechaCreacionRegistro", "fechaSincronizacion",
      // Tercer origen: van al FINAL para no correr de lugar las columnas (y los
      // datos) que ya existen. Los encabezados se escriben solos al primer envío.
      // No cambiar de lugar las columnas de esta pestaña: la app las llena por posición.
      "origen3Tipo", "origen3Nombre", "kgOrigen3",
    ],
  },
  movimientoInsumo: {
    name: "Movimientos Insumos",
    headers: [
      "id", "tipo", "fecha", "proveedorNombre", "ordenTrabajoNombre", "contratistaNombre",
      "insumoNombre", "unidad", "cantidad", "observaciones", "fechaCreacionRegistro",
      "fechaSincronizacion",
      // La foto del remito, si se sacó una (ver guardarFotoEnDrive).
      "fotoUrl",
      // Agregado para llevar stock por galpón (empresas con más de un
      // depósito, ej. LCDP, 2026-08-21): en Ingreso/Salida/Devolución,
      // galponNombre es a qué galpón corresponde. En "movimiento" (ver tipo
      // "movimiento" — transferencia entre galpones o ajuste por
      // diferencia, no afecta ninguna orden ni la cuenta de un
      // contratista), galponNombre es el origen (transferencia) o el
      // galpón ajustado (ajuste), y galponDestinoNombre el destino (solo
      // transferencia). Van al final para no correr de lugar los datos ya
      // cargados en empresas que no usan galpones (quedan vacías ahí).
      "galponNombre", "galponDestinoNombre", "subtipoMovimiento", "tipoDiferencia",
    ],
  },
  aplicacionFitosanitaria: {
    name: "Fitosanitarios",
    headers: [
      "id", "fecha", "contratistaNombre", "loteNombre", "hectareas",
      "producto1Nombre", "producto1Cantidad", "producto1Unidad",
      "producto2Nombre", "producto2Cantidad", "producto2Unidad",
      "producto3Nombre", "producto3Cantidad", "producto3Unidad",
      "producto4Nombre", "producto4Cantidad", "producto4Unidad",
      "producto5Nombre", "producto5Cantidad", "producto5Unidad",
      "comentarios", "fechaCreacionRegistro", "fechaSincronizacion",
      // Va al final para no correr de lugar los datos ya cargados en planillas existentes.
      "producto6Nombre", "producto6Cantidad", "producto6Unidad",
      "ordenTrabajoNombre",
    ],
  },
  avanceSiembra: {
    name: "Avance Siembra",
    headers: [
      "id", "fecha", "loteNombre", "cultivo", "hasSembradas", "comentarios", "marcaCierre",
      "fechaCreacionRegistro", "fechaSincronizacion",
      "campaniaNombre",
    ],
  },
  cierreSiembra: {
    name: "Cierres Siembra",
    headers: [
      "id", "fecha", "loteNombre", "cultivo", "semillaKg", "semillaVariedad", "semillaBolsas",
      "semillaHibrido", "fertilizanteKg", "fertilizanteTipo", "comentarios",
      "fechaCreacionRegistro", "fechaSincronizacion",
      "campaniaNombre",
    ],
  },
  ajusteSiloBolsa: {
    name: "Ajustes Silo Bolsa",
    headers: [
      "id", "fecha", "siloBolsaNombre", "cultivo", "kgTotalInicial", "kgTotalRetirado",
      "diferenciaKg", "tipoDiferencia", "observaciones", "fechaCreacionRegistro", "fechaSincronizacion",
      // Va al final para no correr de lugar los datos ya cargados: campaña del
      // silo bolsa que se finalizó (heredada del maestro, no se elige a mano).
      "campaniaNombre",
    ],
  },
  ordenTrabajo: {
    name: "Órdenes de Trabajo",
    // La carga esta pensada para el asesor, directo en esta pestaña (no hay
    // formulario de alta en la app — Órdenes de Trabajo pasó a ser de solo
    // lectura para los contratistas, 2026-08-17). Cada producto ahora es
    // dosis por hectárea, no cantidad total fija — la app calcula la
    // necesidad total multiplicando por "has". Reordenado 2026-08-17 para
    // que se cargue de corrido (nombre, contratista, lotes, has, fechas,
    // productos) y con "has" pegado a "lotesNombres" para completarlo más
    // fácil; "id" y las fechas de sistema van al final — no hace falta
    // tocarlas nunca, se llenan solas (ver aplicarValidacionOrdenesTrabajo,
    // que además las pinta de gris y arma los desplegables validados).
    headers: [
      "nombre", "contratistaNombre", "lotesNombres", "has", "fechaAsignacion", "fechaLimite",
      "producto1Nombre", "producto1DosisPorHa", "producto1Unidad",
      "producto2Nombre", "producto2DosisPorHa", "producto2Unidad",
      "producto3Nombre", "producto3DosisPorHa", "producto3Unidad",
      "producto4Nombre", "producto4DosisPorHa", "producto4Unidad",
      "producto5Nombre", "producto5DosisPorHa", "producto5Unidad",
      "producto6Nombre", "producto6DosisPorHa", "producto6Unidad",
      "observaciones", "id", "fechaCreacion", "fechaCreacionRegistro", "fechaSincronizacion",
      // Va al final para no correr de lugar los datos ya cargados. "Anulada"
      // cancela la orden sin borrar la fila (borrarla no la saca de los
      // celulares); vacío o "Activa" la deja vigente.
      "estado",
      // Zona a aplicar dentro de los lotes de la orden (cuando NO va todo el
      // lote): texto JSON con los polígonos [[lng,lat],...] que se marcan desde
      // la app (ver guardarZonaOrden). La llena el sistema, no hace falta tocarla;
      // vacía = va todo el lote.
      "zona",
    ],
  },
};

// Pestañas de maestros: las edita la persona directamente en la Sheet.
// La app las lee (POST con accion:"leerMaestros") para importar Lotes, Insumos, etc.
// sin tipearlos a mano.
const MAESTROS_SHEETS = {
  lotes: { name: "Maestros - Lotes", headers: ["nombre", "cultivo"] },
  // campaniaNombre agregado al final (2026-08-15): a qué campaña pertenece
  // cada silo bolsa, para poder generar métricas por campaña más adelante y
  // para que dos silos con el mismo nombre+cultivo de campañas distintas no
  // se traten como el mismo pool de stock (ver agruparSilosPorNombreCultivo
  // en stockUtils.js). Completar a mano por fila, igual que las demás
  // columnas de este maestro — no hace falta que coincida con ninguna
  // campaña "activa" en particular, es la campaña en la que se armó ESE silo.
  silosBolsa: { name: "Maestros - Silos Bolsa", headers: ["nombre", "cultivo", "kgTotalInicial", "campaniaNombre"] },
  corredores: { name: "Maestros - Corredores", headers: ["nombre"] },
  insumos: { name: "Maestros - Insumos", headers: ["nombre", "unidad"] },
  proveedores: { name: "Maestros - Proveedores", headers: ["nombre"] },
  contratistas: { name: "Maestros - Contratistas", headers: ["nombre"] },
  campanias: { name: "Maestros - Campañas", headers: ["nombre", "activa"] },
  planSiembra: { name: "Maestros - Plan Siembra", headers: ["loteNombre", "cultivo", "superficieTeorica", "campaniaNombre"] },
  // Depósitos/galpones para llevar el stock de Insumos desglosado por lugar
  // físico (ver Insumos → Movimiento en la app). En empresas de un solo
  // depósito esta pestaña queda vacía y la app se comporta igual que
  // siempre (un solo pool de stock).
  galpones: { name: "Maestros - Galpones", headers: ["nombre"] },
};

// Pestaña chica de clave/valor para ajustes puntuales editables desde la
// Sheet sin tocar código — hoy solo tiene "resetVersion" (ver más abajo,
// forzarResetTelefonos), pero sirve como lugar genérico si hace falta otro
// ajuste similar más adelante.
const CONFIG_SHEET = { name: "Config", headers: ["clave", "valor"] };

/**
 * Correr esta función UNA vez desde el editor (▶) para crear las pestañas con sus
 * encabezados. Google va a pedir autorización la primera vez: es normal, hay que
 * aceptar (la app es tuya, solo actúa sobre esta planilla). Si ya la corriste antes
 * y agregaste pestañas de maestros nuevas, volver a correrla es seguro (no borra nada).
 */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (key) {
    crearPestana(ss, SHEETS[key]);
  });
  Object.keys(MAESTROS_SHEETS).forEach(function (key) {
    crearPestana(ss, MAESTROS_SHEETS[key]);
  });
  crearPestana(ss, CONFIG_SHEET);
  asegurarValorConfigInicial("resetVersion", 0);
  ["Hoja 1", "Sheet1"].forEach(function (n) {
    const s = ss.getSheetByName(n);
    if (s && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  aplicarValidacionCampanias();
  aplicarValidacionOrdenesTrabajo();
}

/**
 * Se corre sola cada vez que se abre la planilla (trigger simple de Apps
 * Script, no hace falta activarlo a mano) y agrega el menú "App de Campo"
 * con acciones que conviene poder hacer sin entrar al editor de código.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("App de Campo")
    .addItem("Forzar reset en todos los celulares...", "forzarResetTelefonos")
    .addToUi();
}

/**
 * Lee un valor guardado en la pestaña "Config" (clave/valor). Devuelve null
 * si esa clave todavía no tiene fila.
 */
function leerValorConfig(clave) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(CONFIG_SHEET.name);
  if (!hoja) return null;
  const lastRow = hoja.getLastRow();
  if (lastRow < 2) return null;
  const filas = hoja.getRange(2, 1, lastRow - 1, 2).getValues();
  for (const fila of filas) {
    if (String(fila[0]).trim() === clave) return fila[1];
  }
  return null;
}

/**
 * Escribe (o crea) la fila clave/valor de "Config" correspondiente a clave.
 */
function escribirValorConfig(clave, valor) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(CONFIG_SHEET.name);
  if (!hoja) {
    crearPestana(ss, CONFIG_SHEET);
    hoja = ss.getSheetByName(CONFIG_SHEET.name);
  }
  const lastRow = hoja.getLastRow();
  if (lastRow >= 2) {
    const claves = hoja.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < claves.length; i++) {
      if (String(claves[i][0]).trim() === clave) {
        hoja.getRange(i + 2, 2).setValue(valor);
        return;
      }
    }
  }
  hoja.appendRow([clave, valor]);
}

// Se llama desde setup(): asegura que "resetVersion" tenga un valor inicial
// en Config, sin pisar uno que ya se haya subido a mano (correr setup() de
// nuevo después de forzar un reset no debe volver el contador para atrás).
function asegurarValorConfigInicial(clave, porDefecto) {
  if (leerValorConfig(clave) === null) {
    escribirValorConfig(clave, porDefecto);
  }
}

/**
 * Sube en 1 el contador "resetVersion" de Config. Cada celular lo revisa al
 * sincronizar (viene incluido en la respuesta de "leerMaestros"): si ve un
 * número más alto que el que tiene guardado, borra TODO lo que tiene
 * guardado localmente y vuelve a descargar todo de cero desde esta
 * planilla (ver verificarResetRemoto() en app.js). No es instantáneo: se
 * aplica recién la próxima vez que cada celular sincronice con conexión.
 * Antes de tocar nada, muestra un aviso que hay que confirmar a propósito.
 */
function forzarResetTelefonos() {
  const ui = SpreadsheetApp.getUi();
  const mensaje =
    "Esto va a borrar los datos guardados en TODOS los celulares que usan esta app " +
    "y hacer que vuelvan a descargar todo de cero desde esta planilla.\n\n" +
    "Usalo solo cuando ya borraste o reorganizaste algo grande directo en la Sheet " +
    "(por ejemplo, el stock de Insumos o las Aplicaciones de Fitosanitarios) y " +
    "necesitás que los celulares dejen de mostrar lo viejo.\n\n" +
    "Tené en cuenta:\n" +
    "• No es instantáneo: se aplica recién la próxima vez que cada celular abra " +
    "la app CON conexión a internet.\n" +
    "• Si un celular tiene algo cargado todavía sin sincronizar, no se le borra " +
    "nada — espera solo a que sincronice y reintenta después, sin perder nada.\n" +
    "• Esto no borra ni modifica nada de esta planilla, solo lo que cada celular " +
    "tiene guardado en su propia memoria.\n\n" +
    "¿Confirmás que querés forzar el reset en todos los celulares?";
  const respuesta = ui.alert("Forzar reset en todos los celulares", mensaje, ui.ButtonSet.OK_CANCEL);
  if (respuesta !== ui.Button.OK) return;
  const actual = Number(leerValorConfig("resetVersion")) || 0;
  escribirValorConfig("resetVersion", actual + 1);
  ui.alert("Listo. Se va a aplicar en cada celular la próxima vez que sincronice con conexión a internet.");
}

/**
 * Lee la columna A (a partir de la fila 2) de una pestaña de maestro y
 * devuelve los nombres no vacíos — helper chico para armar listas de
 * desplegables sin repetir el mismo getRange/getValues/filter cada vez.
 */
function nombresDeMaestro(nombrePestana) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(nombrePestana);
  if (!hoja) return [];
  const lastRow = hoja.getLastRow();
  if (lastRow < 2) return [];
  return hoja
    .getRange(2, 1, lastRow - 1, 1)
    .getValues()
    .map(function (r) { return String(r[0]).trim(); })
    .filter(function (n) { return n !== ""; });
}

/**
 * Arma los desplegables validados de "Órdenes de Trabajo" (contratista,
 * lotes, cada producto y su unidad) contra los maestros correspondientes, y
 * pinta de gris las columnas que llena el sistema (id y las 3 fechas de
 * sincronización) para que se note a simple vista que no hay que tocarlas.
 * Se corre sola al final de setup() — si algún maestro todavía no tiene
 * filas cargadas, esa validación puntual se salta (no deja una lista vacía
 * que bloquee todo).
 */
function aplicarValidacionOrdenesTrabajo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(SHEETS.ordenTrabajo.name);
  if (!hoja) return;
  const headers = SHEETS.ordenTrabajo.headers;
  const FILAS = 499;

  function colDe(campo) {
    return headers.indexOf(campo) + 1;
  }

  // Contratista: desplegable estricto (un solo contratista por orden).
  const contratistas = nombresDeMaestro(MAESTROS_SHEETS.contratistas.name);
  if (contratistas.length > 0) {
    const regla = SpreadsheetApp.newDataValidation().requireValueInList(contratistas, true).setAllowInvalid(false).build();
    const col = colDe("contratistaNombre");
    if (col > 0) hoja.getRange(2, col, FILAS, 1).setDataValidation(regla);
  }

  // Lotes: desplegable SUGERIDO, no estricto — una orden puede tener varios
  // lotes separados por coma en la misma celda, y una validación estricta
  // rechazaría eso. Ayuda a elegir el nombre exacto sin tipeo cuando es un
  // solo lote, pero deja escribir una lista igual.
  const lotes = nombresDeMaestro(MAESTROS_SHEETS.lotes.name);
  if (lotes.length > 0) {
    const regla = SpreadsheetApp.newDataValidation().requireValueInList(lotes, true).setAllowInvalid(true).build();
    const col = colDe("lotesNombres");
    if (col > 0) hoja.getRange(2, col, FILAS, 1).setDataValidation(regla);
  }

  // Productos: desplegable estricto contra Maestros - Insumos, uno por cada
  // una de las 6 filas de producto posibles.
  const insumos = nombresDeMaestro(MAESTROS_SHEETS.insumos.name);
  if (insumos.length > 0) {
    const reglaProducto = SpreadsheetApp.newDataValidation().requireValueInList(insumos, true).setAllowInvalid(false).build();
    for (let i = 1; i <= 6; i++) {
      const col = colDe("producto" + i + "Nombre");
      if (col > 0) hoja.getRange(2, col, FILAS, 1).setDataValidation(reglaProducto);
    }
  }

  // Unidad: desplegable estricto con las unidades que ya existen en
  // Maestros - Insumos (ej. Kg, Lts, Bls) — evita variantes tipo "kg"/"Kg."
  // que después no coincidan al comparar contra el insumo real.
  const ssInsumos = ss.getSheetByName(MAESTROS_SHEETS.insumos.name);
  if (ssInsumos) {
    const lastRow = ssInsumos.getLastRow();
    const unidadesSet = {};
    if (lastRow >= 2) {
      ssInsumos.getRange(2, 1, lastRow - 1, 2).getValues().forEach(function (fila) {
        const u = String(fila[1] || "").trim();
        if (u) unidadesSet[u] = true;
      });
    }
    const unidades = Object.keys(unidadesSet);
    if (unidades.length > 0) {
      const reglaUnidad = SpreadsheetApp.newDataValidation().requireValueInList(unidades, true).setAllowInvalid(false).build();
      for (let i = 1; i <= 6; i++) {
        const col = colDe("producto" + i + "Unidad");
        if (col > 0) hoja.getRange(2, col, FILAS, 1).setDataValidation(reglaUnidad);
      }
    }
  }

  // Estado: "Activa" o "Anulada". Una orden anulada deja de verse como
  // pendiente en todos los celulares la próxima vez que sincronizan.
  const colEstado = colDe("estado");
  if (colEstado > 0) {
    const reglaEstado = SpreadsheetApp.newDataValidation().requireValueInList(["Activa", "Anulada"], true).setAllowInvalid(false).build();
    hoja.getRange(2, colEstado, FILAS, 1).setDataValidation(reglaEstado);
  }

  // Columnas que llena el sistema, no el asesor — se pintan de gris para
  // que se note a simple vista que no hay que tocarlas.
  ["id", "fechaCreacion", "fechaCreacionRegistro", "fechaSincronizacion", "zona"].forEach(function (campo) {
    const col = colDe(campo);
    if (col > 0) hoja.getRange(1, col, 500, 1).setBackground("#e8e8e8");
  });
}

/**
 * Convierte la columna "campaniaNombre" de Silos Bolsa y Plan de Siembra en
 * una lista desplegable con los nombres que hoy existen en "Maestros -
 * Campañas", en vez de texto libre. Así se evita el problema real que ya
 * pasó una vez (una campaña "2025/26" con barra, escrita a mano, terminó
 * creando una campaña fantasma separada de la "2025-26" real con guion) —
 * ahora solo se puede elegir un nombre que YA existe, no tipear uno nuevo
 * por error. Se corre sola al final de setup(), así que se mantiene
 * actualizada cada vez que se agrega/renombra una campaña y se vuelve a
 * correr setup() (idempotente, no rompe nada si se corre de más). Si
 * "Maestros - Campañas" todavía no tiene ninguna fila cargada, no hace nada
 * (evita dejar una lista vacía que bloquee cualquier valor).
 */
function aplicarValidacionCampanias() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hojaCampanias = ss.getSheetByName(MAESTROS_SHEETS.campanias.name);
  if (!hojaCampanias) return;
  const lastRow = hojaCampanias.getLastRow();
  if (lastRow < 2) return;

  const nombres = hojaCampanias
    .getRange(2, 1, lastRow - 1, 1)
    .getValues()
    .map(function (r) { return String(r[0]).trim(); })
    .filter(function (n) { return n !== ""; });
  if (nombres.length === 0) return;

  const regla = SpreadsheetApp.newDataValidation()
    .requireValueInList(nombres, true)
    .setAllowInvalid(false)
    .build();

  [MAESTROS_SHEETS.silosBolsa, MAESTROS_SHEETS.planSiembra].forEach(function (cfg) {
    const hoja = ss.getSheetByName(cfg.name);
    if (!hoja) return;
    const col = cfg.headers.indexOf("campaniaNombre") + 1;
    if (col < 1) return;
    // Rango amplio (499 filas) para cubrir filas que se agreguen después,
    // sin tener que correr esto de nuevo cada vez que se suma una carga.
    hoja.getRange(2, col, 499, 1).setDataValidation(regla);
  });
}

function crearPestana(ss, cfg) {
  let sheet = ss.getSheetByName(cfg.name);
  if (!sheet) sheet = ss.insertSheet(cfg.name);
  sheet.getRange(1, 1, 1, cfg.headers.length).setValues([cfg.headers]);
  sheet.setFrozenRows(1);
}

/**
 * Reacomoda las filas YA CARGADAS de una pestaña al orden nuevo de
 * sheetCfg.headers, sin perder ni desalinear ningún dato — lee cada fila
 * usando el encabezado REAL que hoy tiene la fila 1 (no un orden fijo
 * pegado en el código), la reconstruye por nombre de columna, y reescribe
 * toda la pestaña con el orden nuevo. Segura de correr de más: si la fila 1
 * ya está en el orden nuevo, no hace nada. No se llama directo — usar los
 * wrappers de abajo (uno por pestaña) para poder elegirlos por nombre en el
 * desplegable de funciones del editor (▶).
 */
function migrarOrdenColumnas(sheetCfg) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetCfg.name);
  if (!sheet) {
    Logger.log('No existe la pestaña "' + sheetCfg.name + '".');
    return;
  }
  const headerActual = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const nuevoOrden = sheetCfg.headers;
  if (JSON.stringify(headerActual) === JSON.stringify(nuevoOrden)) {
    Logger.log("Ya está en el orden nuevo, no hace falta correr esto de nuevo.");
    return;
  }
  const lastRow = sheet.getLastRow();
  const filasViejas = lastRow >= 2
    ? sheet.getRange(2, 1, lastRow - 1, headerActual.length).getValues()
    : [];
  const filasNuevas = filasViejas.map(function (fila) {
    const obj = {};
    headerActual.forEach(function (h, i) { obj[h] = fila[i]; });
    return nuevoOrden.map(function (h) { return obj[h] !== undefined ? obj[h] : ""; });
  });
  sheet.clearContents();
  sheet.getRange(1, 1, 1, nuevoOrden.length).setValues([nuevoOrden]);
  if (filasNuevas.length > 0) {
    sheet.getRange(2, 1, filasNuevas.length, nuevoOrden.length).setValues(filasNuevas);
  }
  sheet.setFrozenRows(1);
  Logger.log("Migradas " + filasNuevas.length + " filas al orden nuevo en \"" + sheetCfg.name + "\".");
}

/**
 * Correr esta función UNA sola vez desde el editor (▶) después de pegar un
 * cambio que reordena SHEETS.cargaGranos.headers, para reacomodar las filas
 * YA CARGADAS al orden nuevo sin perder ni desalinear ningún dato. Lee cada
 * fila existente usando el encabezado REAL que hoy tiene la fila 1 de la
 * planilla (no un orden fijo pegado en el código), la reconstruye por
 * nombre de columna, y reescribe toda la pestaña con el orden nuevo.
 * Segura de correr de más: si la fila 1 ya está en el orden nuevo, no hace
 * nada (evita reinterpretar datos ya migrados con el header viejo).
 */
function migrarOrdenColumnasCargaGranos() {
  migrarOrdenColumnas(SHEETS.cargaGranos);
}

/**
 * Mismo criterio que migrarOrdenColumnasCargaGranos(), para "Órdenes de
 * Trabajo" — correr UNA vez después de pegar el cambio que reordenó sus
 * columnas (has al lado de lotesNombres, id al final). Nota: como el
 * producto1Cantidad viejo se renombró a producto1DosisPorHa (son conceptos
 * distintos, no una cantidad total), esa columna puntual no se migra con
 * datos viejos — queda vacía para completarla de nuevo con la dosis real.
 */
function migrarOrdenColumnasOrdenesTrabajo() {
  migrarOrdenColumnas(SHEETS.ordenTrabajo);
}

/**
 * Correr esta función UNA vez desde el editor (▶) para completar "kgOrigen1"
 * en las filas viejas que quedaron vacías ahí — son cargas hechas ANTES de
 * que el backend tuviera esa columna, así que el dato nunca se guardó (el
 * cliente ya lo mandaba, pero el Code.gs viejo lo ignoraba). Se puede
 * reconstruir sin ambigüedad porque kgNeto siempre es kgOrigen1+kgOrigen2:
 * kgOrigen1 = kgNeto - kgOrigen2 (con kgOrigen2 en 0 para cargas de un solo
 * origen, da el total completo). Solo toca filas con kgOrigen1 vacío — no
 * pisa ningún valor ya cargado por una sincronización posterior a este fix.
 */
function backfillKgOrigen1CargaGranos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEETS.cargaGranos.name);
  if (!sheet) {
    Logger.log('No existe la pestaña "' + SHEETS.cargaGranos.name + '".');
    return;
  }
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const colKgOrigen1 = headers.indexOf("kgOrigen1");
  const colKgOrigen2 = headers.indexOf("kgOrigen2");
  const colKgOrigen3 = headers.indexOf("kgOrigen3"); // puede no existir (-1)
  const colKgNeto = headers.indexOf("kgNeto");
  if (colKgOrigen1 === -1 || colKgOrigen2 === -1 || colKgNeto === -1) {
    Logger.log("Faltan columnas kgOrigen1/kgOrigen2/kgNeto en la fila 1 — no se puede completar.");
    return;
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const rango = sheet.getRange(2, 1, lastRow - 1, headers.length);
  const filas = rango.getValues();
  let completadas = 0;
  filas.forEach(function (fila) {
    if (fila[colKgOrigen1] === "" || fila[colKgOrigen1] === null) {
      const kgNeto = parseFloat(fila[colKgNeto]) || 0;
      const kgOrigen2 = parseFloat(fila[colKgOrigen2]) || 0;
      const kgOrigen3 = colKgOrigen3 === -1 ? 0 : parseFloat(fila[colKgOrigen3]) || 0;
      fila[colKgOrigen1] = kgNeto - kgOrigen2 - kgOrigen3;
      completadas++;
    }
  });
  rango.setValues(filas);
  Logger.log("Completadas " + completadas + " filas con kgOrigen1 calculado (kgNeto - kgOrigen2).");
}

/**
 * Todo pasa por POST (incluida la lectura de maestros). Los pedidos GET a un Web App
 * de Apps Script no siempre devuelven headers CORS utilizables desde fetch() en el
 * navegador (por el redirect interno a script.googleusercontent.com), así que se evita
 * doGet por completo y se usa un campo "accion" para distinguir lectura de escritura.
 */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.token !== SHARED_SECRET) {
      return respond({ ok: false, error: "token inválido" });
    }

    if (body.accion === "leerMaestros") {
      return responderMaestros();
    }
    if (body.accion === "leerRegistros") {
      return responderRegistros();
    }

    if (body.accion === "guardarZonaOrden") {
      return guardarZonaOrden(body.nombre, body.zona);
    }

    if (body.accion === "reasignarContratistaOrden") {
      return reasignarContratistaOrden(body.nombre, body.contratistaNombre);
    }
    if (body.accion === "editarProductosOrden") {
      return editarProductosOrden(body.nombre, body.productos);
    }
    if (body.accion === "actualizarRegistro") {
      return actualizarRegistro(body.tipo, body.registro, null);
    }
    if (body.accion === "eliminarRegistro") {
      return eliminarRegistro(body.tipo, body.id, null);
    }

    const cfg = SHEETS[body.tipo];
    if (!cfg) {
      return respond({ ok: false, error: "tipo desconocido: " + body.tipo });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(cfg.name);
    if (!sheet) {
      crearPestana(ss, cfg);
      sheet = ss.getSheetByName(cfg.name);
    }
    const r = body.registro || {};
    // Un mismo registro puede llegar DOS veces (el celular no recibió la respuesta y
    // reintenta, o dos pestañas sincronizan a la vez): se serializa con un candado y,
    // si ese id ya está en la pestaña, no se vuelve a agregar (se contesta ok igual,
    // así el celular lo da por sincronizado y deja de reenviarlo).
    const candado = LockService.getScriptLock();
    candado.waitLock(30000);
    let avisarAplicacion = false;
    try {
      asegurarEncabezados(sheet, cfg);
      const colId = cfg.headers.indexOf("id") + 1;
      const ultima = sheet.getLastRow();
      if (colId > 0 && r.id && ultima >= 2) {
        const ids = sheet.getRange(2, colId, ultima - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0]) === String(r.id)) {
            const colFoto = cfg.headers.indexOf("fotoUrl") + 1;
            const fotoExistente = colFoto > 0 ? String(sheet.getRange(i + 2, colFoto).getValue() || "") : "";
            return respond({ ok: true, fotoUrl: fotoExistente, duplicado: true });
          }
        }
      }
      let fotoUrl = "";
      if (r.fotoBase64) {
        fotoUrl = guardarFotoEnDrive(r.fotoBase64, body.tipo, r.id);
      }
      const row = cfg.headers.map(function (h) {
        if (h === "fechaSincronizacion") return new Date().toISOString();
        if (h === "fotoUrl") return fotoUrl;
        const v = r[h];
        if (v === undefined || v === null) return "";
        if (typeof v === "object") return JSON.stringify(v);
        return v;
      });
      sheet.appendRow(row);
      // Solo las aplicaciones fitosanitarias nuevas avisan por mail (no los duplicados
      // de arriba, ni las correcciones/eliminaciones, ni insumos ni cargas).
      avisarAplicacion = body.tipo === "aplicacionFitosanitaria";
      return respond({ ok: true, fotoUrl: fotoUrl });
    } finally {
      candado.releaseLock();
      // Fuera del candado para no hacer esperar a otros celulares mientras sale el mail.
      if (avisarAplicacion) enviarAvisoAplicacion(r);
    }
  } catch (err) {
    return respond({ ok: false, error: String(err) });
  }
}

// ---------------------------------------------------------------------------
// Aviso por mail cuando llega una aplicación fitosanitaria desde la app
// ---------------------------------------------------------------------------

// A quién se avisa. Dejar "" para que le llegue a la cuenta de Google dueña de esta
// planilla; o poner uno o varios mails separados por coma: "a@gmail.com, b@gmail.com".
const EMAIL_AVISO_APLICACIONES = "";

// Nunca rompe el guardado: si el mail falla (permiso, tope diario), la aplicación ya
// quedó en la planilla y el error solo se anota en el registro de ejecuciones.
function enviarAvisoAplicacion(r) {
  try {
    const destino = String(EMAIL_AVISO_APLICACIONES || "").trim() || Session.getEffectiveUser().getEmail();
    if (!destino) return;
    if (MailApp.getRemainingDailyQuota() < 1) return;

    const productos = [];
    for (let i = 1; i <= 7; i++) {
      const nombre = r["producto" + i + "Nombre"];
      if (!nombre) continue;
      const cant = r["producto" + i + "Cantidad"];
      const unidad = r["producto" + i + "Unidad"];
      productos.push("  • " + nombre + (cant !== undefined && cant !== null && cant !== "" ? ": " + cant + (unidad ? " " + unidad : "") : ""));
    }
    const fecha = formatearFechaAviso(r.fecha);
    const lote = r.loteNombre || "(sin lote)";
    const lineas = [
      "Se registró una aplicación de fitosanitarios desde la app.",
      "",
      "Fecha: " + fecha,
      "Lote: " + lote + (r.hectareas ? " (" + r.hectareas + " has)" : ""),
      "Contratista: " + (r.contratistaNombre || "-"),
    ];
    if (r.ordenTrabajoNombre) lineas.push("Orden de trabajo: " + r.ordenTrabajoNombre);
    lineas.push("", "Productos:");
    lineas.push(productos.length ? productos.join("\n") : "  (sin productos cargados)");
    if (r.comentarios) lineas.push("", "Comentarios: " + r.comentarios);
    lineas.push("", "Planilla: " + SpreadsheetApp.getActiveSpreadsheet().getUrl());

    MailApp.sendEmail({
      to: destino,
      subject: EMPRESA_NOMBRE + " – Aplicación fitosanitaria: " + lote + " (" + fecha + ")",
      body: lineas.join("\n"),
      name: "App de Campo " + EMPRESA_NOMBRE,
    });
  } catch (err) {
    console.error("No se pudo enviar el aviso de aplicación: " + err);
  }
}

function formatearFechaAviso(f) {
  const m = String(f || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(f || "-");
}

// Correr UNA vez a mano desde el editor (menú "Ejecutar" → probarAvisoAplicacion):
// Google pide autorizar el envío de mails y manda un aviso de ejemplo. Después de
// autorizar, crear "Nueva versión" en Implementar → Administrar implementaciones.
function probarAvisoAplicacion() {
  enviarAvisoAplicacion({
    fecha: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd"),
    contratistaNombre: "Contratista de prueba",
    loteNombre: "Lote de prueba",
    hectareas: 100,
    producto1Nombre: "Glifosato", producto1Cantidad: 2, producto1Unidad: "lt/ha",
    producto2Nombre: "2,4-D", producto2Cantidad: 0.5, producto2Unidad: "lt/ha",
    ordenTrabajoNombre: "OT de prueba",
    comentarios: "Este es un mail de prueba: no se guardó nada en la planilla.",
  });
}

// Carpeta de Drive por tipo de registro, dentro de "App de Campo - Fotos/<EMPRESA_NOMBRE>/".
// Agregar una entrada acá cuando se sume otro formulario con foto (ej. Órdenes de Trabajo).
const CARPETAS_POR_TIPO = {
  cargaGranos: "Carga de Granos",
  movimientoInsumo: "Insumos - Remitos",
};

// Guarda la foto (viene en base64 desde el cliente, ya comprimida) en Drive,
// ordenada en "App de Campo - Fotos/<empresa>/<tema>/", y devuelve el link.
// Si algo falla, devuelve "" en vez de tirar error — no tiene que bloquear
// el guardado del resto del registro por un problema con la foto.
function guardarFotoEnDrive(fotoBase64, tipo, idRegistro) {
  try {
    const partes = String(fotoBase64).split(",");
    const datos = partes.length > 1 ? partes[1] : partes[0];
    const bytes = Utilities.base64Decode(datos);
    const blob = Utilities.newBlob(bytes, "image/jpeg", (idRegistro || "foto") + ".jpg");
    const carpetaPadre = CARPETA_DRIVE_PADRE_ID ? DriveApp.getFolderById(CARPETA_DRIVE_PADRE_ID) : null;
    const raiz = obtenerOCrearCarpeta("App de Campo - Fotos", carpetaPadre);
    const carpetaEmpresa = obtenerOCrearCarpeta(EMPRESA_NOMBRE, raiz);
    const carpetaTema = obtenerOCrearCarpeta(CARPETAS_POR_TIPO[tipo] || "Otros", carpetaEmpresa);
    const file = carpetaTema.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (err) {
    return "";
  }
}

function obtenerOCrearCarpeta(nombre, padre) {
  const base = padre || DriveApp;
  const existentes = base.getFoldersByName(nombre);
  return existentes.hasNext() ? existentes.next() : base.createFolder(nombre);
}

/**
 * Pasa una orden de trabajo a otro contratista (se pide desde la app, en Órdenes →
 * Reasignar). Busca la fila por el nombre de la orden y cambia la columna
 * "contratistaNombre"; el nuevo contratista tiene que existir en "Maestros - Contratistas".
 * Cada cambio queda anotado en "Historial de cambios". Los celulares toman el cambio
 * en su próxima sincronización: a uno le desaparece la orden y al otro le aparece.
 */
function reasignarContratistaOrden(nombre, contratistaNombre) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfg = SHEETS.ordenTrabajo;
  const hoja = ss.getSheetByName(cfg.name);
  if (!hoja) return respond({ ok: false, noEncontrada: true, error: 'No existe la pestaña "' + cfg.name + '".' });
  const pedido = String(contratistaNombre || "").trim();
  const canonico = nombresDeMaestro(MAESTROS_SHEETS.contratistas.name).filter(function (n) {
    return n.toLowerCase() === pedido.toLowerCase();
  })[0];
  if (!canonico) return respond({ ok: false, error: 'El contratista "' + pedido + '" no está en "' + MAESTROS_SHEETS.contratistas.name + '".' });
  const colNombre = cfg.headers.indexOf("nombre") + 1;
  const colContratista = cfg.headers.indexOf("contratistaNombre") + 1;
  const buscado = String(nombre || "").trim().toLowerCase();
  const lastRow = hoja.getLastRow();
  let filas = 0;
  if (buscado && lastRow >= 2) {
    const nombres = hoja.getRange(2, colNombre, lastRow - 1, 1).getValues();
    for (let i = 0; i < nombres.length; i++) {
      if (String(nombres[i][0]).trim().toLowerCase() !== buscado) continue;
      const celda = hoja.getRange(i + 2, colContratista);
      const antes = String(celda.getValue()).trim();
      filas++;
      if (antes === canonico) continue;
      // El desplegable de la celda es estricto y se arma con "setup": si el contratista se
      // agregó después, rechazaría la escritura. Se saca un instante y se vuelve a poner.
      const regla = celda.getDataValidation();
      celda.clearDataValidations();
      celda.setValue(canonico);
      if (regla) celda.setDataValidation(regla);
      registrarHistorial("reasignar contratista", cfg.name, String(nombres[i][0]).trim(), { contratistaNombre: antes }, { contratistaNombre: canonico }, antes + " → " + canonico);
    }
  }
  if (filas === 0) return respond({ ok: false, noEncontrada: true, error: "orden no encontrada: " + nombre });
  SpreadsheetApp.flush();
  return respond({ ok: true, filas: filas, contratistaNombre: canonico });
}

/**
 * Cambia los productos, dosis y unidades de una orden de trabajo (se pide desde la app,
 * en Órdenes → Editar productos). "productos" es la lista COMPLETA como queda: [{ nombre,
 * dosisPorHa, unidad }] (de 1 hasta el máximo de la pestaña). Cada producto tiene que existir en "Maestros - Insumos".
 * Los lugares de producto que sobran quedan vacíos. Se anota en "Historial de cambios".
 */
function editarProductosOrden(nombre, productos) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfg = SHEETS.ordenTrabajo;
  const hoja = ss.getSheetByName(cfg.name);
  if (!hoja) return respond({ ok: false, noEncontrada: true, error: 'No existe la pestaña "' + cfg.name + '".' });
  // Cuántos productos admite la pestaña (6 o 7, según las columnas de esta empresa).
  const maxProductos = cfg.headers.filter(function (h) { return /^producto\d+Nombre$/.test(h); }).length;
  if (!Array.isArray(productos) || productos.length < 1 || productos.length > maxProductos) {
    return respond({ ok: false, error: "la orden tiene que llevar entre 1 y " + maxProductos + " productos" });
  }
  const hojaInsumos = ss.getSheetByName(MAESTROS_SHEETS.insumos.name);
  const insumos = hojaInsumos && hojaInsumos.getLastRow() >= 2
    ? hojaInsumos.getRange(2, 1, hojaInsumos.getLastRow() - 1, 2).getValues()
    : [];
  const limpios = [];
  const vistos = {};
  for (let i = 0; i < productos.length; i++) {
    const p = productos[i] || {};
    const pedido = String(p.nombre || "").trim();
    const insumo = insumos.filter(function (f) { return String(f[0]).trim().toLowerCase() === pedido.toLowerCase(); })[0];
    if (!insumo) return respond({ ok: false, error: 'El producto "' + pedido + '" no está en "' + MAESTROS_SHEETS.insumos.name + '".' });
    const canonico = String(insumo[0]).trim();
    if (vistos[canonico.toLowerCase()]) return respond({ ok: false, error: 'El producto "' + canonico + '" está repetido.' });
    vistos[canonico.toLowerCase()] = true;
    const dosis = parseFloat(p.dosisPorHa);
    if (!(dosis > 0)) return respond({ ok: false, error: 'La dosis de "' + canonico + '" tiene que ser mayor a 0.' });
    const unidad = String(p.unidad || insumo[1] || "").trim();
    limpios.push({ nombre: canonico, dosisPorHa: dosis, unidad: unidad });
  }
  const colNombre = cfg.headers.indexOf("nombre") + 1;
  const colPrimero = cfg.headers.indexOf("producto1Nombre") + 1;
  const buscado = String(nombre || "").trim().toLowerCase();
  const lastRow = hoja.getLastRow();
  let filas = 0;
  if (buscado && lastRow >= 2) {
    const nombres = hoja.getRange(2, colNombre, lastRow - 1, 1).getValues();
    for (let i = 0; i < nombres.length; i++) {
      if (String(nombres[i][0]).trim().toLowerCase() !== buscado) continue;
      filas++;
      const rango = hoja.getRange(i + 2, colPrimero, 1, maxProductos * 3); // cada producto: nombre, dosis, unidad
      const antesVals = rango.getValues()[0];
      const antes = [];
      for (let k = 0; k < maxProductos; k++) {
        if (String(antesVals[k * 3]).trim() !== "") antes.push({ nombre: antesVals[k * 3], dosisPorHa: antesVals[k * 3 + 1], unidad: antesVals[k * 3 + 2] });
      }
      const nuevos = [];
      for (let k = 0; k < maxProductos; k++) {
        const p = limpios[k];
        nuevos.push(p ? p.nombre : "", p ? p.dosisPorHa : "", p ? p.unidad : "");
      }
      // Los desplegables de producto y unidad son estrictos y se arman con "setup": si hay un
      // producto o unidad que se agregó después, rechazarían la escritura. Se sacan un
      // instante y se vuelven a poner.
      const reglas = rango.getDataValidations();
      rango.clearDataValidations();
      rango.setValues([nuevos]);
      rango.setDataValidations(reglas);
      registrarHistorial("editar productos de orden", cfg.name, String(nombres[i][0]).trim(), { productos: antes }, { productos: limpios }, "productos y dosis de la orden");
    }
  }
  if (filas === 0) return respond({ ok: false, noEncontrada: true, error: "orden no encontrada: " + nombre });
  SpreadsheetApp.flush();
  return respond({ ok: true, filas: filas });
}

// ---------------------------------------------------------------------------
// Corregir y eliminar registros desde la app (celular).
// Solo para estos tipos (los que cargan los operarios y se pueden confundir).
// Cada cambio queda registrado en la pestaña "Historial de cambios" con cómo
// estaba la fila antes y cómo quedó, para poder revisarlo o recuperarlo.
// ---------------------------------------------------------------------------
const TIPOS_EDITABLES = ["cargaGranos", "movimientoInsumo", "aplicacionFitosanitaria"];
const HOJA_HISTORIAL = "Historial de cambios";
const HISTORIAL_ENCABEZADOS = ["fecha y hora", "acción", "pestaña", "id", "qué cambió", "fila antes (JSON)", "fila después (JSON)"];

// Fecha/hora de una celda en texto estable (Sheets entrega objetos Date).
function valorPlano(v) {
  if (v instanceof Date) {
    const zona = Session.getScriptTimeZone();
    const sinHora = v.getHours() === 0 && v.getMinutes() === 0 && v.getSeconds() === 0;
    return Utilities.formatDate(v, zona, sinHora ? "yyyy-MM-dd" : "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v === null || v === undefined ? "" : v;
}

function filaComoObjeto(headers, valores) {
  const o = {};
  headers.forEach(function (h, i) { o[h] = valorPlano(valores[i]); });
  return o;
}

// Escribe una línea en "Historial de cambios" (la crea si no existe). Un problema acá
// nunca tiene que impedir el cambio en sí.
function registrarHistorial(accion, nombrePestana, id, antes, despues, queCambio) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let hoja = ss.getSheetByName(HOJA_HISTORIAL);
    if (!hoja) {
      hoja = ss.insertSheet(HOJA_HISTORIAL);
      hoja.getRange(1, 1, 1, HISTORIAL_ENCABEZADOS.length).setValues([HISTORIAL_ENCABEZADOS]);
      hoja.setFrozenRows(1);
    }
    hoja.appendRow([
      new Date().toISOString(),
      accion,
      nombrePestana,
      id,
      queCambio || "",
      antes ? JSON.stringify(antes) : "",
      despues ? JSON.stringify(despues) : "",
    ]);
  } catch (err) {
    Logger.log("No se pudo escribir el historial: " + err);
  }
}

// Números de fila (2 en adelante) cuyo id coincide.
function filasPorId(sheet, cfg, id) {
  const colId = cfg.headers.indexOf("id") + 1;
  const ultima = sheet.getLastRow();
  const encontradas = [];
  if (colId < 1 || !id || ultima < 2) return encontradas;
  const ids = sheet.getRange(2, colId, ultima - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) encontradas.push(i + 2);
  }
  return encontradas;
}

// Un contratista solo puede tocar filas con su nombre (sin acceso restringido: todas).
function esDelContratista(cfg, valores, acceso) {
  if (!acceso || !acceso.contratista) return true;
  const i = cfg.headers.indexOf("contratistaNombre");
  return i >= 0 && mismoNombre(valores[i], acceso.contratista);
}

function valorParaCelda(v) {
  if (v === undefined || v === null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return v;
}

/**
 * Reemplaza los datos de una fila ya cargada (la busca por id). No toca el id, la
 * fecha de alta ni el link de la foto; un campo que el pedido no trae queda como estaba.
 * Si la fila no existe (alguien la borró en la planilla) la agrega, para no perder
 * lo que se cargó desde el celular.
 */
function actualizarRegistro(tipo, r, acceso) {
  if (TIPOS_EDITABLES.indexOf(tipo) === -1) return respond({ ok: false, error: "tipo no editable: " + tipo });
  r = r || {};
  if (!r.id) return respond({ ok: false, error: "falta el id del registro" });
  if (acceso && acceso.contratista) {
    // Un contratista solo toca Fitosanitarios y siempre a su nombre.
    if (tipo !== "aplicacionFitosanitaria") return respond({ ok: false, error: "no autorizado" });
    r.contratistaNombre = acceso.contratista;
  }
  const cfg = SHEETS[tipo];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(cfg.name);
  if (!sheet) {
    crearPestana(ss, cfg);
    sheet = ss.getSheetByName(cfg.name);
  }
  const candado = LockService.getScriptLock();
  candado.waitLock(30000);
  try {
    asegurarEncabezados(sheet, cfg);
    const filas = filasPorId(sheet, cfg, r.id);
    const n = cfg.headers.length;
    if (filas.length === 0) {
      const nueva = cfg.headers.map(function (h) {
        if (h === "fechaSincronizacion") return new Date().toISOString();
        return valorParaCelda(r[h]);
      });
      sheet.appendRow(nueva);
      SpreadsheetApp.flush();
      registrarHistorial("AGREGADO (no estaba en la planilla)", cfg.name, r.id, null, filaComoObjeto(cfg.headers, nueva), "");
      return respond({ ok: true, agregado: true });
    }
    const rango = sheet.getRange(filas[0], 1, 1, n);
    const antes = rango.getValues()[0];
    if (!esDelContratista(cfg, antes, acceso)) return respond({ ok: false, error: "no autorizado" });
    const despues = cfg.headers.map(function (h, i) {
      if (h === "id" || h === "fechaSincronizacion") return antes[i];
      if (h === "fechaCreacionRegistro") return antes[i] !== "" ? antes[i] : valorParaCelda(r[h]);
      if (h === "fotoUrl") return antes[i] !== "" ? antes[i] : valorParaCelda(r[h]);
      if (r[h] === undefined) return antes[i];
      return valorParaCelda(r[h]);
    });
    const objAntes = filaComoObjeto(cfg.headers, antes);
    const objDespues = filaComoObjeto(cfg.headers, despues);
    const cambios = [];
    cfg.headers.forEach(function (h) {
      if (h === "fechaSincronizacion") return;
      if (String(objAntes[h]) !== String(objDespues[h])) cambios.push(h + ": " + objAntes[h] + " → " + objDespues[h]);
    });
    if (cambios.length === 0) return respond({ ok: true, sinCambios: true });
    rango.setValues([despues]);
    // Fuerza a Google a aplicar la escritura ACÁ, dentro del try: si algo la rechaza
    // (ej. una validación de datos de la columna) vuelve como mensaje legible.
    SpreadsheetApp.flush();
    registrarHistorial("EDITADO", cfg.name, r.id, objAntes, objDespues, cambios.join(" | "));
    return respond({ ok: true, actualizado: true });
  } finally {
    candado.releaseLock();
  }
}

/**
 * Elimina de la planilla la fila con ese id (y las repetidas, si las hubiera), dejando
 * una copia de cómo estaba en "Historial de cambios". Si ya no está, contesta ok igual
 * (el celular solo necesita saber que la fila ya no existe).
 */
function eliminarRegistro(tipo, id, acceso) {
  if (TIPOS_EDITABLES.indexOf(tipo) === -1) return respond({ ok: false, error: "tipo no editable: " + tipo });
  if (!id) return respond({ ok: false, error: "falta el id del registro" });
  if (acceso && acceso.contratista && tipo !== "aplicacionFitosanitaria") return respond({ ok: false, error: "no autorizado" });
  const cfg = SHEETS[tipo];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(cfg.name);
  if (!sheet) return respond({ ok: true, noEncontrada: true });
  const candado = LockService.getScriptLock();
  candado.waitLock(30000);
  try {
    const n = cfg.headers.length;
    const filas = filasPorId(sheet, cfg, id).filter(function (fila) {
      return esDelContratista(cfg, sheet.getRange(fila, 1, 1, n).getValues()[0], acceso);
    });
    if (filas.length === 0) return respond({ ok: true, noEncontrada: true });
    // Se guarda en el historial ANTES de borrar.
    filas.forEach(function (fila) {
      const valores = sheet.getRange(fila, 1, 1, n).getValues()[0];
      registrarHistorial("ELIMINADO", cfg.name, id, filaComoObjeto(cfg.headers, valores), null, "");
    });
    // De abajo hacia arriba para que los números de fila no se corran.
    filas.slice().reverse().forEach(function (fila) { sheet.deleteRow(fila); });
    SpreadsheetApp.flush();
    return respond({ ok: true, eliminadas: filas.length });
  } finally {
    candado.releaseLock();
  }
}

function responderMaestros() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const maestros = {};
  Object.keys(MAESTROS_SHEETS).forEach(function (key) {
    const cfg = MAESTROS_SHEETS[key];
    const sheet = ss.getSheetByName(cfg.name);
    maestros[key] = sheet ? leerPestana(sheet, cfg.headers) : [];
  });
  const resetVersion = Number(leerValorConfig("resetVersion")) || 0;
  return respond({ ok: true, maestros: maestros, resetVersion: resetVersion });
}

function responderRegistros() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const registros = {};
  Object.keys(SHEETS).forEach(function (key) {
    const cfg = SHEETS[key];
    const sheet = ss.getSheetByName(cfg.name);
    registros[key] = sheet ? leerPestana(sheet, cfg.headers) : [];
  });
  return respond({ ok: true, registros: registros });
}

/**
 * Si la pestaña tiene menos columnas que las que ahora define la app (se agregó una
 * al final, ej. el 3er origen), crea las que faltan y escribe sus títulos en la fila
 * 1. Solo completa encabezados vacíos: no cambia ni mueve nada de lo ya cargado.
 */
function asegurarEncabezados(sheet, cfg) {
  const n = cfg.headers.length;
  if (sheet.getMaxColumns() < n) sheet.insertColumnsAfter(sheet.getMaxColumns(), n - sheet.getMaxColumns());
  const actual = sheet.getRange(1, 1, 1, n).getValues()[0];
  for (let i = 0; i < n; i++) {
    if (String(actual[i]).trim() === "") sheet.getRange(1, i + 1).setValue(cfg.headers[i]);
  }
}

/**
 * Limpieza para correr UNA vez a mano desde el editor (▶): en cada pestaña borra
 * las filas repetidas (mismo id), dejando la primera. Solo borra una fila si es
 * idéntica a la primera salvo la fecha de sincronización; si difiere en algo, no la
 * toca y la avisa. Muestra el resumen en pantalla y en Ver → Registros.
 */
function eliminarDuplicadosPorId() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const resumen = [];
  Object.keys(SHEETS).forEach(function (key) {
    const cfg = SHEETS[key];
    const sheet = ss.getSheetByName(cfg.name);
    const colId = cfg.headers.indexOf("id");
    if (!sheet || colId < 0 || sheet.getLastRow() < 2) return;
    const colSync = cfg.headers.indexOf("fechaSincronizacion");
    const columnas = Math.min(cfg.headers.length, sheet.getLastColumn());
    const valores = sheet.getRange(2, 1, sheet.getLastRow() - 1, columnas).getValues();
    const vistos = {};
    const borrar = [];
    valores.forEach(function (fila, i) {
      const id = String(fila[colId]).trim();
      if (!id) return;
      if (vistos[id] === undefined) {
        vistos[id] = i;
        return;
      }
      const primera = valores[vistos[id]];
      const igual = fila.every(function (v, c) { return c === colSync || String(v) === String(primera[c]); });
      if (igual) borrar.push(i + 2);
      else resumen.push(cfg.name + ": la fila " + (i + 2) + " repite el id de la fila " + (vistos[id] + 2) + " pero tiene datos distintos: NO se tocó.");
    });
    borrar.reverse().forEach(function (n) { sheet.deleteRow(n); });
    if (borrar.length) resumen.push(cfg.name + ": " + borrar.length + " fila(s) repetida(s) borrada(s).");
  });
  const texto = resumen.length ? resumen.join("\n") : "No había filas repetidas.";
  Logger.log(texto);
  try {
    SpreadsheetApp.getActive().toast(texto.replace(/\n/g, " · "), "Duplicados", 10);
  } catch (e) {}
  return texto;
}

function leerPestana(sheet, headers) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  // Una columna agregada al final después de armar la pestaña (ej. "estado")
  // puede no existir todavía en la Sheet hasta correr setup(); se lee solo lo
  // que hay y el resto queda vacío, en vez de fallar toda la lectura.
  const columnas = Math.min(headers.length, sheet.getLastColumn());
  const values = sheet.getRange(2, 1, lastRow - 1, columnas).getValues();
  return values
    .filter(function (row) { return String(row[0]).trim() !== ""; })
    .map(function (row) {
      const obj = {};
      headers.forEach(function (h, i) { obj[h] = i < row.length ? row[i] : ""; });
      return obj;
    });
}

function respond(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Guarda la zona a aplicar de una orden (la marca quien administra desde la app,
 * sobre una orden que YA está en la planilla). Busca la fila por el nombre de la
 * orden y escribe el JSON en la columna "zona"; zona vacía = va todo el lote.
 * Si la columna todavía no existe en la pestaña, la crea al final.
 */
function guardarZonaOrden(nombre, zona) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfg = SHEETS.ordenTrabajo;
  const hoja = ss.getSheetByName(cfg.name);
  if (!hoja) return respond({ ok: false, noEncontrada: true, error: 'No existe la pestaña "' + cfg.name + '".' });
  const texto = zona === undefined || zona === null ? "" : String(zona);
  if (texto.length > 45000) return respond({ ok: false, error: "la zona es demasiado grande" });
  const colNombre = cfg.headers.indexOf("nombre") + 1;
  const colZona = cfg.headers.indexOf("zona") + 1;
  if (hoja.getMaxColumns() < colZona) hoja.insertColumnsAfter(hoja.getMaxColumns(), colZona - hoja.getMaxColumns());
  // Si la columna tiene una validación de datos vieja (por ejemplo un desplegable que
  // quedó de una versión anterior de las columnas), escribir cualquier texto fallaba al
  // final del script con un error que no se podía atrapar. Se limpia la validación de
  // esta columna: "zona" la llena el sistema, no hace falta que valide nada.
  hoja.getRange(1, colZona, Math.max(hoja.getMaxRows(), 2), 1).clearDataValidations();
  if (hoja.getRange(1, colZona).getValue() !== "zona") hoja.getRange(1, colZona).setValue("zona");
  const buscado = String(nombre || "").trim().toLowerCase();
  const lastRow = hoja.getLastRow();
  let filas = 0;
  if (buscado && lastRow >= 2) {
    const nombres = hoja.getRange(2, colNombre, lastRow - 1, 1).getValues();
    for (let i = 0; i < nombres.length; i++) {
      if (String(nombres[i][0]).trim().toLowerCase() === buscado) {
        hoja.getRange(i + 2, colZona).setValue(texto);
        filas++;
      }
    }
  }
  if (filas === 0) return respond({ ok: false, noEncontrada: true, error: "orden no encontrada: " + nombre });
  // Fuerza a Google a aplicar la escritura ACÁ, dentro del try de doPost: si algo la
  // rechaza, vuelve como mensaje legible y no como una página de error.
  SpreadsheetApp.flush();
  return respond({ ok: true, filas: filas });
}
