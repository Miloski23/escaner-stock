/**
 * ============================================================
 *  BD STOCK — ESCÁNER · Backend
 *  Convierte esta hoja de cálculo en la base de datos y la API
 *  de la app de escaneo de códigos de barras.
 *
 *  Autor: Milovan Aros (Miloski23)
 *
 *  CÓMO FUNCIONA, EN CORTO
 *  La app del celular le pega a la URL de esta aplicación web
 *  con un parámetro "accion". Este archivo decide qué hacer,
 *  lee o escribe en las pestañas, y devuelve un JSON.
 *
 *  LAS COLUMNAS NO ESTÁN FIJAS EN EL CÓDIGO
 *  Este script lee la fila 1 de cada pestaña para saber dónde
 *  está cada columna. Puedes agregar, quitar o mover columnas
 *  en la hoja sin tocar una línea de acá.
 *  Lo único que no puede faltar en Productos es: codigo, nombre, stock.
 * ============================================================
 */

// ---------- Nombres de las pestañas ----------
var HOJA_PRODUCTOS   = 'Productos';
var HOJA_MOVIMIENTOS = 'Movimientos';
var HOJA_CONFIG      = 'Config';

// Columnas sin las cuales el sistema no puede operar
var COLUMNAS_MINIMAS = ['codigo', 'nombre', 'stock'];


/* ============================================================
 *  1. PUNTO DE ENTRADA
 *  Todo lo que llega desde la app pasa por acá.
 * ============================================================ */

function doGet(e) {
  try {
    var p = (e && e.parameter) ? e.parameter : {};
    var accion = String(p.accion || '').trim();

    // El ping es lo único que no pide token: sirve para
    // comprobar desde el navegador que la API está viva.
    if (accion === 'ping') {
      return responder({
        ok: true,
        mensaje: 'API viva',
        empresa: config('EMPRESA') || 'Sin nombre',
        hora: ahora()
      });
    }

    verificarToken(p.token);

    switch (accion) {
      case 'buscar':
        return responder(buscarProducto(p.codigo));

      case 'listar':
        return responder({ ok: true, productos: listarProductos() });

      case 'movimiento':
        return responder(registrarMovimiento({
          codigo:   p.codigo,
          tipo:     p.tipo,
          cantidad: p.cantidad,
          usuario:  p.usuario,
          nota:     p.nota
        }));

      case 'alta':
        return responder(crearProducto({
          codigo:  p.codigo,
          nombre:  p.nombre,
          formato: p.formato,
          unidad:  p.unidad,
          stock:   p.stock,
          minimo:  p.minimo,
          usuario: p.usuario
        }));

      default:
        return error('Acción desconocida: "' + accion + '". Válidas: ping, buscar, listar, movimiento, alta.');
    }

  } catch (err) {
    return error(err.message);
  }
}

// Apps Script exige doPost para aceptar POST. Lo mandamos al
// mismo lugar por si más adelante la app cambia de método.
function doPost(e) {
  return doGet(e);
}


/* ============================================================
 *  2. OPERACIONES
 * ============================================================ */

/** Busca un producto por su código de barras. */
function buscarProducto(codigo) {
  codigo = normalizarCodigo(codigo);
  if (!codigo) return { ok: false, error: 'Falta el código' };

  var t = leerTabla(HOJA_PRODUCTOS);
  var fila = buscarFila(t, codigo);

  if (fila === -1) {
    return {
      ok: true,
      encontrado: false,
      codigo: codigo,
      permitirAlta: (config('PERMITIR_ALTA') || 'SI').toUpperCase() === 'SI'
    };
  }

  return { ok: true, encontrado: true, producto: aObjeto(t, fila) };
}


/** Devuelve todos los productos activos. */
function listarProductos() {
  var t = leerTabla(HOJA_PRODUCTOS);
  var salida = [];

  for (var i = 0; i < t.filas.length; i++) {
    var prod = aObjeto(t, i);
    if (!prod.codigo) continue;

    // Si existe la columna "activo", respetamos el NO.
    if ('activo' in prod && String(prod.activo).toUpperCase() === 'NO') continue;

    salida.push(prod);
  }
  return salida;
}


/**
 * Registra una entrada o salida y actualiza el stock.
 * Usa un candado para que dos personas escaneando al mismo
 * tiempo no se pisen el saldo.
 */
function registrarMovimiento(datos) {
  var codigo   = normalizarCodigo(datos.codigo);
  var tipo     = String(datos.tipo || '').trim().toUpperCase();
  var cantidad = parseInt(datos.cantidad, 10);
  var usuario  = String(datos.usuario || 'sin identificar').trim();
  var nota     = String(datos.nota || '').trim();

  if (!codigo)                         return { ok: false, error: 'Falta el código' };
  if (tipo !== 'ENTRADA' && tipo !== 'SALIDA' && tipo !== 'AJUSTE')
                                       return { ok: false, error: 'Tipo inválido: use ENTRADA, SALIDA o AJUSTE' };
  if (isNaN(cantidad) || cantidad <= 0) return { ok: false, error: 'La cantidad debe ser un número mayor que cero' };

  var candado = LockService.getScriptLock();
  try {
    candado.waitLock(20000); // espera hasta 20 s su turno
  } catch (err) {
    return { ok: false, error: 'El sistema está ocupado, intenta de nuevo en unos segundos' };
  }

  try {
    var hoja = hojaDe(HOJA_PRODUCTOS);
    var t    = leerTabla(HOJA_PRODUCTOS);
    var fila = buscarFila(t, codigo);

    if (fila === -1) return { ok: false, error: 'Ese código no está en el inventario', encontrado: false };

    var prod   = aObjeto(t, fila);
    var actual = parseInt(prod.stock, 10) || 0;
    var delta  = (tipo === 'SALIDA') ? -cantidad : cantidad;
    if (tipo === 'AJUSTE') delta = cantidad - actual; // deja el stock EN la cantidad indicada

    var nuevo = actual + delta;

    var permiteNegativo = (config('PERMITIR_NEGATIVO') || 'NO').toUpperCase() === 'SI';
    if (nuevo < 0 && !permiteNegativo) {
      return {
        ok: false,
        error: 'No alcanza el stock. Hay ' + actual + ' y se intentó sacar ' + cantidad + '.',
        stockActual: actual
      };
    }

    // Escribir el nuevo stock (+2 porque la fila 1 son los títulos
    // y las filas de la hoja parten en 1, no en 0)
    hoja.getRange(fila + 2, t.col.stock + 1).setValue(nuevo);

    // Si existe la columna "actualizado", le ponemos la fecha
    if ('actualizado' in t.col) {
      hoja.getRange(fila + 2, t.col.actualizado + 1).setValue(ahora());
    }

    escribirMovimiento({
      codigo:   codigo,
      nombre:   prod.nombre,
      tipo:     tipo,
      cantidad: Math.abs(delta),
      saldo:    nuevo,
      usuario:  usuario,
      nota:     nota
    });

    prod.stock = nuevo;
    return { ok: true, producto: prod, anterior: actual, nuevo: nuevo, tipo: tipo };

  } finally {
    candado.releaseLock(); // soltar siempre, pase lo que pase
  }
}


/** Crea un producto nuevo a partir de un código desconocido. */
function crearProducto(datos) {
  if ((config('PERMITIR_ALTA') || 'SI').toUpperCase() !== 'SI') {
    return { ok: false, error: 'La creación de productos está desactivada en la pestaña Config' };
  }

  var codigo = normalizarCodigo(datos.codigo);
  var nombre = String(datos.nombre || '').trim();
  if (!codigo) return { ok: false, error: 'Falta el código' };
  if (!nombre) return { ok: false, error: 'Falta el nombre del producto' };

  var candado = LockService.getScriptLock();
  try { candado.waitLock(20000); }
  catch (err) { return { ok: false, error: 'El sistema está ocupado, intenta de nuevo' }; }

  try {
    var hoja = hojaDe(HOJA_PRODUCTOS);
    var t    = leerTabla(HOJA_PRODUCTOS);

    if (buscarFila(t, codigo) !== -1) {
      return { ok: false, error: 'Ese código ya existe en el inventario' };
    }

    var stock = parseInt(datos.stock, 10); if (isNaN(stock) || stock < 0) stock = 0;
    var minimo = parseInt(datos.minimo, 10); if (isNaN(minimo) || minimo < 0) minimo = 0;

    // Armamos la fila respetando el orden real de las columnas
    var valores = {
      codigo: codigo,
      nombre: nombre,
      formato: String(datos.formato || '').trim(),
      unidad: String(datos.unidad || 'unidades').trim(),
      stock: stock,
      minimo: minimo,
      activo: 'SI',
      actualizado: ahora()
    };

    var fila = [];
    for (var i = 0; i < t.titulos.length; i++) {
      var titulo = t.titulos[i];
      fila.push(titulo in valores ? valores[titulo] : '');
    }

    hoja.appendRow(fila);

    // El código debe quedar como texto, nunca como número
    hoja.getRange(hoja.getLastRow(), t.col.codigo + 1)
        .setNumberFormat('@').setValue(codigo);

    escribirMovimiento({
      codigo: codigo, nombre: nombre, tipo: 'ALTA',
      cantidad: stock, saldo: stock,
      usuario: String(datos.usuario || 'sin identificar').trim(),
      nota: 'Producto creado desde la app'
    });

    return { ok: true, producto: valores };

  } finally {
    candado.releaseLock();
  }
}


/** Agrega una fila al registro de movimientos. */
function escribirMovimiento(m) {
  var hoja = hojaDe(HOJA_MOVIMIENTOS);
  var t    = leerTabla(HOJA_MOVIMIENTOS);

  var valores = {
    fecha_hora: ahora(),
    codigo: m.codigo, nombre: m.nombre, tipo: m.tipo,
    cantidad: m.cantidad, saldo: m.saldo,
    usuario: m.usuario, nota: m.nota
  };

  var fila = [];
  for (var i = 0; i < t.titulos.length; i++) {
    var titulo = t.titulos[i];
    fila.push(titulo in valores ? valores[titulo] : '');
  }

  hoja.appendRow(fila);

  if ('codigo' in t.col) {
    hoja.getRange(hoja.getLastRow(), t.col.codigo + 1)
        .setNumberFormat('@').setValue(m.codigo);
  }
}


/* ============================================================
 *  3. LECTURA DE LA HOJA
 *  Acá vive la flexibilidad: nada asume en qué letra
 *  de columna está cada dato.
 * ============================================================ */

function hojaDe(nombre) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) throw new Error('No existe la pestaña "' + nombre + '" en esta hoja de cálculo');
  return hoja;
}

/**
 * Lee una pestaña completa y devuelve:
 *   titulos : ['codigo','nombre',...]  tal como están en la fila 1
 *   col     : { codigo: 0, nombre: 1, ... }  dónde está cada una
 *   filas   : los datos, sin la fila de títulos
 */
function leerTabla(nombre) {
  var datos = hojaDe(nombre).getDataRange().getValues();
  if (datos.length === 0) throw new Error('La pestaña "' + nombre + '" está vacía');

  var titulos = datos[0].map(function (t) {
    return String(t).trim().toLowerCase();
  });

  var col = {};
  titulos.forEach(function (t, i) { if (t) col[t] = i; });

  if (nombre === HOJA_PRODUCTOS) {
    COLUMNAS_MINIMAS.forEach(function (req) {
      if (!(req in col)) {
        throw new Error('A la pestaña Productos le falta la columna obligatoria "' + req + '"');
      }
    });
  }

  return { titulos: titulos, col: col, filas: datos.slice(1) };
}

/** Convierte una fila en un objeto con los nombres de columna como llaves. */
function aObjeto(t, indiceFila) {
  var obj = {};
  var fila = t.filas[indiceFila];
  t.titulos.forEach(function (titulo, i) {
    if (titulo) obj[titulo] = (fila[i] === undefined || fila[i] === null) ? '' : fila[i];
  });
  if ('codigo' in obj) obj.codigo = normalizarCodigo(obj.codigo);
  if ('stock'  in obj) obj.stock  = parseInt(obj.stock, 10) || 0;
  if ('minimo' in obj) obj.minimo = parseInt(obj.minimo, 10) || 0;
  return obj;
}

/** Devuelve el índice de la fila con ese código, o -1. */
function buscarFila(t, codigo) {
  var c = t.col.codigo;
  for (var i = 0; i < t.filas.length; i++) {
    if (normalizarCodigo(t.filas[i][c]) === codigo) return i;
  }
  return -1;
}

/** Lee un valor de la pestaña Config. */
function config(clave) {
  var datos = hojaDe(HOJA_CONFIG).getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][0]).trim().toUpperCase() === String(clave).toUpperCase()) {
      return String(datos[i][1]).trim();
    }
  }
  return '';
}


/* ============================================================
 *  4. UTILIDADES
 * ============================================================ */

/** Quita espacios y deja el código como texto limpio. */
function normalizarCodigo(valor) {
  if (valor === undefined || valor === null) return '';
  var s = String(valor).trim();
  // Si Google lo convirtió a número (1.23E+12), lo devolvemos a dígitos
  if (/^\d+(\.\d+)?[eE]\+?\d+$/.test(s)) s = Number(s).toFixed(0);
  return s.replace(/\s+/g, '');
}

function ahora() {
  var tz = config('ZONA_HORARIA') || 'America/Santiago';
  return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
}

function verificarToken(recibido) {
  var esperado = config('TOKEN');
  if (!esperado) throw new Error('No hay TOKEN configurado en la pestaña Config');
  if (String(recibido || '').trim() !== esperado) throw new Error('Token inválido');
}

function responder(objeto) {
  return ContentService
    .createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

function error(mensaje) {
  return responder({ ok: false, error: mensaje });
}


/* ============================================================
 *  5. MENÚ EN LA HOJA
 *  Esto es lo que permite que otra persona copie la hoja
 *  a su propio Drive y la deje operativa sin tocar código.
 * ============================================================ */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚙ Escáner')
    .addItem('Conectar un celular', 'abrirPanel')
    .addSeparator()
    .addItem('Preparar esta copia (clave nueva)', 'prepararCopia')
    .addItem('Revisar que todo esté bien', 'revisarHoja')
    .addToUi();
}

/* ------------------------------------------------------------
 *  PANEL DE CONEXIÓN
 *  Muestra el link de invitación y su código QR. Es lo único
 *  que el dueño de la hoja necesita abrir.
 * ------------------------------------------------------------ */
function abrirPanel() {
  var html = HtmlService.createHtmlOutputFromFile('Panel')
    .setWidth(460).setHeight(620);
  SpreadsheetApp.getUi().showModalDialog(html, 'Conectar un celular');
}

/** Lo que el panel necesita saber. Lo llama desde el navegador. */
function datosDelPanel() {
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) {}

  var token = config('TOKEN');
  var appUrl = config('APP_URL') || 'https://miloski23.github.io/escaner-stock/';
  var empresa = config('EMPRESA') || '';

  var invitacion = '';
  if (url && token) {
    var paquete = Utilities.base64EncodeWebSafe(
      JSON.stringify({ u: url, t: token }), Utilities.Charset.UTF_8
    ).replace(/=+$/, '');
    invitacion = appUrl.replace(/\/+$/, '/') + '#c=' + paquete;
  }

  var filas = 0;
  try { filas = leerTabla(HOJA_PRODUCTOS).filas.length; } catch (e) {}

  return {
    publicada: !!url,
    empresa: empresa,
    invitacion: invitacion,
    appUrl: appUrl,
    productos: filas
  };
}

/** El panel puede cambiar el nombre de la empresa sin salir de ahí. */
function guardarEmpresa(nombre) {
  nombre = String(nombre || '').trim();
  if (!nombre) return { ok: false, error: 'Escribe un nombre' };
  escribirConfig('EMPRESA', nombre, 'Nombre que muestra la app en la cabecera');
  return { ok: true, empresa: nombre };
}

/** Escribe o actualiza una clave de la pestaña Config. */
function escribirConfig(clave, valor, descripcion) {
  var hoja = hojaDe(HOJA_CONFIG);
  var datos = hoja.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][0]).trim().toUpperCase() === String(clave).toUpperCase()) {
      hoja.getRange(i + 1, 2).setValue(valor);
      return;
    }
  }
  hoja.appendRow([clave, valor, descripcion || '']);
}

/**
 * Genera una clave nueva. Se usa cuando alguien copia esta hoja
 * a su propio Drive: así cada copia tiene su propia llave y los
 * celulares de una no entran a la otra.
 */
function prepararCopia() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert(
    'Preparar esta copia',
    'Se va a generar una clave nueva para esta hoja.\n\n' +
    'Los celulares que ya estaban conectados dejarán de funcionar ' +
    'hasta que les pases el nuevo link de invitación.\n\n¿Continuar?',
    ui.ButtonSet.YES_NO
  );
  if (r !== ui.Button.YES) return;

  var letras = 'abcdefghijklmnopqrstuvwxyz0123456789';
  var token = 'stk_';
  for (var i = 0; i < 28; i++) {
    token += letras.charAt(Math.floor(Math.random() * letras.length));
  }
  escribirConfig('TOKEN', token, 'Clave secreta de esta copia. No la compartas fuera del equipo.');

  ui.alert(
    'Clave nueva lista',
    'Ahora abre "⚙ Escáner → Conectar un celular" para obtener el link de invitación.',
    ui.ButtonSet.OK
  );
  abrirPanel();
}

/** Chequeo rápido de que la hoja está bien armada. */
function revisarHoja() {
  var problemas = [];

  [HOJA_PRODUCTOS, HOJA_MOVIMIENTOS, HOJA_CONFIG].forEach(function (n) {
    if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n)) {
      problemas.push('Falta la pestaña "' + n + '"');
    }
  });

  if (problemas.length === 0) {
    try {
      var t = leerTabla(HOJA_PRODUCTOS);
      COLUMNAS_MINIMAS.forEach(function (c) {
        if (!(c in t.col)) problemas.push('Falta la columna obligatoria "' + c + '" en Productos');
      });
      if (!config('TOKEN')) problemas.push('No hay TOKEN en la pestaña Config');

      var extras = t.titulos.filter(function (x) {
        return x && COLUMNAS_MINIMAS.indexOf(x) === -1;
      });

      if (problemas.length === 0) {
        SpreadsheetApp.getUi().alert(
          'Todo en orden',
          'Productos: ' + t.filas.length + ' filas\n' +
          'Columnas extra detectadas: ' + (extras.join(', ') || 'ninguna') + '\n\n' +
          'Las columnas extra se leen y se devuelven igual, no hay que tocar código.',
          SpreadsheetApp.getUi().ButtonSet.OK
        );
        return;
      }
    } catch (err) {
      problemas.push(err.message);
    }
  }

  SpreadsheetApp.getUi().alert('Hay cosas que revisar', problemas.join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
}
