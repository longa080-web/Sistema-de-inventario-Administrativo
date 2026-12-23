// ============================================================================
// 1. CONFIGURACIÓN DE FIREBASE
// ============================================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js';
import {
    getFirestore,
    collection,
    getDocs,
    updateDoc,
    doc,
    onSnapshot,
    query,
    orderBy,
    writeBatch,
    runTransaction,
    enableIndexedDbPersistence
} from 'https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore.js';

const firebaseConfig = {
    apiKey: 'AIzaSyDDh9GMKi2eOVI1OeuwaBiqlEhjGpphvvk',
    authDomain: 'inventario-administracion.firebaseapp.com',
    projectId: 'inventario-administracion',
    storageBucket: 'inventario-administracion.firebasestorage.app',
    messagingSenderId: '927319095883',
    appId: '1:927319095883:web:7c49d3294d1149990d2bce'
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// Referencias de Firestore y funciones usadas por el resto del script.
window.firebaseDB = db;
window.firebaseFunctions = {
    collection,
    getDocs,
    updateDoc,
    doc,
    onSnapshot,
    query,
    orderBy,
    writeBatch,
    runTransaction
};

console.log('Firebase inicializado correctamente');

// ============================================================================
// 2. CONSTANTES Y ESTADO GLOBAL
// ============================================================================

/** Departamentos base disponibles en los selectores y reportes (se complementan con los detectados en los movimientos). */
const departamentos = [
    'Administración',
    'Tesorería',
    'RRHH',
    'Flota',
    'Almacén',
    'Head End',
    'Seguridad Laboral',
    'Gerencia senior',
    'Sistemas',
    'Colaboradores',
    'Los Ruices',
    'El Rosal',
    'La Naya',
    'TDH',
    'Obras',
    'Comerciales',
    'Obras Corporativo',
    'MSO',
    'El Paraiso',
    'Backbone'
];

/** Nombres de los meses en orden (índice 0 = Enero). */
const MESES = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre'
];

/** Catálogo único de categorías (slug, etiqueta legible y clase visual del badge). */
const CATEGORIAS = [
    { valor: 'papeleria', etiqueta: 'Papelería', badge: 'papeleria' },
    { valor: 'oficina', etiqueta: 'Artículos de Oficina', badge: 'oficina' },
    { valor: 'toner', etiqueta: 'Toner', badge: 'toner' },
    { valor: 'electronica', etiqueta: 'Electrónica', badge: 'electronica' },
    { valor: 'limpieza', etiqueta: 'Limpieza', badge: 'limpieza' },
    { valor: 'otros', etiqueta: 'Otros', badge: 'otros' }
];

/** Acceso rápido por slug a las categorías del catálogo único. */
const CATEGORIAS_POR_VALOR = Object.fromEntries(CATEGORIAS.map((c) => [c.valor, c]));

/** Texto legible de cada categoría (se usa también en reportes y exportaciones). */
const CATEGORIAS_TEXTO = Object.fromEntries(CATEGORIAS.map((c) => [c.valor, c.etiqueta]));

/** Alias de las etiquetas de categoría para reportes PDF/Excel. */
const CATEGORIAS_TEXTO_REPORTE = CATEGORIAS_TEXTO;

/** Catálogo único de unidades de medida con su etiqueta de selector y nombres singular/plural. */
const UNIDADES_MEDIDA = [
    { valor: 'UND', etiqueta: 'Unidades', singular: 'unidad', plural: 'unidades' },
    { valor: 'CAJAS', etiqueta: 'Cajas', singular: 'caja', plural: 'cajas' },
    { valor: 'PAQ', etiqueta: 'Paquetes', singular: 'paquete', plural: 'paquetes' },
    { valor: 'BULTO', etiqueta: 'Bultos', singular: 'bulto', plural: 'bultos' },
    { valor: 'GALON', etiqueta: 'Galones', singular: 'galón', plural: 'galones' },
    { valor: 'LT', etiqueta: 'Litros', singular: 'litro', plural: 'litros' }
];

/** Nombres legibles (singular y plural) de las unidades de medida. */
const UNIDADES_TEXTO = Object.fromEntries(
    UNIDADES_MEDIDA.map((unidad) => [unidad.valor, [unidad.singular, unidad.plural]])
);

/** Máximo de sugerencias de productos mostradas en los autocompletados. */
const MAX_SUGERENCIAS_PRODUCTOS = 25;

/** Decimales usados al redondear stock, stock mínimo y conversiones de unidades. */
const PRECISION_DECIMALES_STOCK = 6;

/** Regla documentada para calcular la cantidad sugerida en el Reorden Automático. */
const REGLA_REORDEN = {
    multiplicadorStockMinimo: 2,
    consumoAltoDiario: 5,
    recargoConsumoAlto: 0.2
};

/** Etiquetas legibles de prioridad en el Reorden Automático. */
const PRIORIDADES_REORDEN_TEXTO = {
    critica: 'CRÍTICA',
    alta: 'ALTA',
    media: 'MEDIA',
    baja: 'BAJA'
};

/** Productos cargados desde Firestore. */
let productos = [];
/** Movimientos (entradas, salidas, ajustes y reposiciones) cargados desde Firestore. */
let movimientos = [];
/** Indica el modo del formulario de producto: 'nuevo' o 'reposicion'. */
let modoFormularioProducto = 'nuevo';
/** Temporizador para aplicar debounce a la búsqueda del inventario. */
let temporizadorBusquedaInventario = null;
/** Indica si la última lectura de Firestore provino de la caché local (sin servidor). */
let ultimaCargaFirestoreDesdeCache = false;
/** Intentos fallidos de inicialización de Firebase antes de mostrar error (evita reintentos infinitos). */
let intentosInicializacionFirebase = 0;
/** Último estado de conexión confirmado por Firestore (.info/connected) o por una lectura del servidor. */
let conexionFirebaseConfirmada = false;
/** Máximo de reintentos para inicializar Firebase cuando el SDK aún no está disponible. */
const MAX_INTENTOS_INICIALIZACION_FIREBASE = 10;
/** Modal abierto actualmente y elemento que tenía el foco antes de abrirlo. */
let modalActivoId = null;
let elementoFocoAntesModal = null;
/** Id del producto en edición o confirmación de desactivación. */
let currentEditId = null;
/** Id del producto cuyo ajuste de stock está abierto. */
let currentAdjustId = null;
/** Id del movimiento en edición o confirmación de eliminación. */
let currentMovEditId = null;
/** Evita que los listeners en tiempo real sobrescriban datos durante la carga inicial. */
let isLoading = false;
/** Caché del cálculo cronológico de stock antes/después (se invalida al cambiar `movimientos` o `productos`). */
let cacheHistorialStock = { movimientos: null, productos: null, historial: null };
/** Índices en memoria para búsquedas rápidas de productos y movimientos (se reconstruyen si cambian los datos). */
let cacheIndiceProductos = {
    productos: null,
    cantidad: -1,
    porId: new Map(),
    porClave: new Map(),
    porNombre: new Map(),
    porCodigo: new Map()
};
let cacheIndiceMovimientos = { movimientos: null, cantidad: -1, porId: new Map() };
/** Caché del resumen de inventario (stock bajo y unidades totales) para no recalcularlo en cada tarjeta. */
let cacheResumenInventario = { productos: null, cantidad: -1, resumen: null };
/** Caché de la lista de departamentos disponibles (base + detectados en movimientos). */
let cacheDepartamentosDisponibles = { movimientos: null, cantidad: -1, lista: null };
/** Temporizador y bandera para sincronizar en Firestore los campos stockAntes/stockDespues. */
let sincronizacionHistorialTimer = null;
let sincronizacionHistorialEnCurso = false;

// ============================================================================
// 3. UTILIDADES GENERALES
// ============================================================================

/** Escapa caracteres especiales de HTML para insertar texto de forma segura en plantillas. */
function escapeHtml(valor) {
    return String(valor ?? '').replace(
        /[&<>"']/g,
        (c) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            })[c]
    );
}

/**
 * Muestra una notificación temporal (toast) en la parte inferior de la pantalla.
 * @param {string} mensaje - Texto de la notificación.
 * @param {'success'|'error'|'warning'|string} tipo - Tipo de aviso (define color e icono).
 */
function mostrarMensaje(mensaje, tipo) {
    const toast = document.createElement('div');
    toast.className = `message-toast ${tipo}`;
    const icono =
        tipo === 'success' ? 'fa-check-circle' : tipo === 'error' ? 'fa-exclamation-circle' : 'fa-info-circle';
    toast.innerHTML = `<i class="fas ${icono}"></i> ${escapeHtml(mensaje)}`;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
}

/** Muestra u oculta la capa de carga superpuesta. */
function mostrarLoading(mostrar) {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.style.display = mostrar ? 'flex' : 'none';
}

/** Normaliza un producto de Firestore: conserva su id y redondea stock y stock mínimo a 6 decimales. */
function normalizarProducto(data, firebaseId) {
    const producto = { ...data, firebaseId: firebaseId || data.firebaseId };
    if (producto.stock !== undefined) {
        producto.stock = redondearNumero(parseFloat(producto.stock) || 0, PRECISION_DECIMALES_STOCK);
    }
    if (producto.stockMinimo !== undefined) {
        producto.stockMinimo = redondearNumero(Number(producto.stockMinimo) || 0, PRECISION_DECIMALES_STOCK);
    }
    return producto;
}

/**
 * Convierte una fecha a objeto Date en hora local del equipo.
 * Acepta Date o textos "YYYY-MM-DD" / "YYYY-MM-DD HH:mm:ss"; devuelve null si no es válida.
 */
function parseFechaLocalSegura(valor) {
    if (!valor) return null;
    if (valor instanceof Date) return isNaN(valor.getTime()) ? null : new Date(valor.getTime());
    const texto = String(valor).trim();
    if (!texto) return null;
    const coincidencia = texto.match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/
    );
    if (coincidencia) {
        const milisegundos = Number((coincidencia[7] || '0').padEnd(3, '0'));
        const fechaLocal = new Date(
            Number(coincidencia[1]),
            Number(coincidencia[2]) - 1,
            Number(coincidencia[3]),
            Number(coincidencia[4] || 0),
            Number(coincidencia[5] || 0),
            Number(coincidencia[6] || 0),
            milisegundos
        );
        return isNaN(fechaLocal.getTime()) ? null : fechaLocal;
    }
    const fecha = new Date(texto);
    return isNaN(fecha.getTime()) ? null : fecha;
}

/** Igual que parseFechaLocalSegura, pero devuelve la fecha actual cuando el valor no es válido. */
function parseFechaLocal(valor) {
    return parseFechaLocalSegura(valor) || new Date();
}

/**
 * Ordena la lista por fecha descendente (lo más reciente primero) calculando cada fecha una sola vez.
 * El orden final es el mismo que ordenar con la fecha, pero mucho más rápido con listas grandes.
 */
function ordenarPorFechaDescendente(lista) {
    const tiempos = new Map();
    lista.forEach((item) => {
        tiempos.set(item, parseFechaLocalSegura(item?.fechaHora)?.getTime() ?? -Infinity);
    });
    lista.sort((a, b) => {
        const tiempoA = tiempos.get(a);
        const tiempoB = tiempos.get(b);
        if (tiempoA === tiempoB) return 0;
        return tiempoB > tiempoA ? 1 : -1;
    });
    return lista;
}

/** Formatea una fecha como "YYYY-MM-DD HH:mm:ss" usando la hora local (evita el desfase de UTC). */
function formatearFechaHora(fechaHoraStr = null) {
    const fechaHora = parseFechaLocal(fechaHoraStr);
    const pad = (n) => String(n).padStart(2, '0');
    const fecha = `${fechaHora.getFullYear()}-${pad(fechaHora.getMonth() + 1)}-${pad(fechaHora.getDate())}`;
    const hora = `${pad(fechaHora.getHours())}:${pad(fechaHora.getMinutes())}:${pad(fechaHora.getSeconds())}`;
    return `${fecha} ${hora}`;
}

/** Formatea una fecha para un input "datetime-local" (YYYY-MM-DDTHH:mm) o devuelve '' si no es válida. */
function formatearFechaHoraInput(fechaHoraStr) {
    const fechaHora = parseFechaLocalSegura(fechaHoraStr);
    if (!fechaHora) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${fechaHora.getFullYear()}-${pad(fechaHora.getMonth() + 1)}-${pad(fechaHora.getDate())}T${pad(
        fechaHora.getHours()
    )}:${pad(fechaHora.getMinutes())}`;
}

/** Devuelve el nombre legible de una unidad de medida (plural por defecto, singular si se indica). */
function obtenerTextoUnidad(unidad, singular = false) {
    const textos = UNIDADES_TEXTO[unidad];
    if (!textos) return String(unidad || '').toLowerCase();
    return singular ? textos[0] : textos[1];
}

/** Indica si un producto coincide con un texto de búsqueda por nombre o código, sin distinguir tildes ni mayúsculas. */
function productoCoincideBusqueda(producto, texto) {
    if (!producto) return false;
    const termino = normalizarTexto(texto).trim();
    if (!termino) return true;
    return (
        normalizarTexto(producto.nombre).includes(termino) || normalizarTexto(producto.codigo).includes(termino)
    );
}

/** Devuelve la fecha actual en formato "YYYY-MM-DD" según la hora local. */
function fechaHoyLocal() {
    return formatearFechaHora().split(' ')[0];
}

/** Pasa un texto a minúsculas y elimina tildes/diacríticos para comparaciones flexibles. */
function normalizarTexto(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

/** Redondea un número a N decimales (sin ceros finales) para usarlo en inputs y cálculos. */
function redondearNumero(valor, decimales = 4) {
    const numero = Number(valor);
    if (!Number.isFinite(numero)) return 0;
    return Number(numero.toFixed(decimales));
}

/** Crea un elemento `<option>` con el valor y el texto indicados. */
function crearOpcionSelect(valor, texto) {
    const opcion = document.createElement('option');
    opcion.value = valor;
    opcion.textContent = texto;
    return opcion;
}

/** Rellena el campo de fecha de asignación con la fecha y hora local actuales (formato datetime-local). */
function establecerFechaAsignacionActual() {
    const campo = document.getElementById('fechaAsignacion');
    if (!campo) return;
    const ahora = new Date();
    ahora.setMinutes(ahora.getMinutes() - ahora.getTimezoneOffset());
    campo.value = ahora.toISOString().slice(0, 16);
}

/** Restablece el valor de un `<select>` después de reconstruir sus opciones; agrega la opción si ya no existe. */
function restaurarValorSelect(select, valor) {
    if (!select || valor === undefined || valor === null || valor === '') return;
    const texto = String(valor);
    select.value = texto;
    if (select.value === texto) return;
    const existe = Array.from(select.options || []).some((opcion) => String(opcion.value) === texto);
    if (!existe && typeof select.appendChild === 'function') select.appendChild(crearOpcionSelect(texto, texto));
    select.value = texto;
}

/** Devuelve la clase visual del badge según la categoría usando el catálogo único (incluye Limpieza). */
function obtenerClaseBadgeCategoria(categoria) {
    const entrada = CATEGORIAS_POR_VALOR[categoria];
    return `badge-${entrada ? entrada.badge : 'otros'}`;
}

/** Devuelve las categorías del catálogo único en formato {valor, texto} para los selectores. */
function obtenerOpcionesCategorias() {
    return CATEGORIAS.map((categoria) => ({ valor: categoria.valor, texto: categoria.etiqueta }));
}

/** Devuelve las unidades de medida del catálogo único en formato {valor, texto} para los selectores. */
function obtenerOpcionesUnidades() {
    return UNIDADES_MEDIDA.map((unidad) => ({ valor: unidad.valor, texto: unidad.etiqueta }));
}

/**
 * Devuelve los departamentos disponibles: primero los base y luego los detectados en los movimientos,
 * sin duplicados (comparación normalizada). Los nuevos se ordenan alfabéticamente al final.
 */
function obtenerDepartamentosDisponibles() {
    if (
        cacheDepartamentosDisponibles.movimientos === movimientos &&
        cacheDepartamentosDisponibles.cantidad === movimientos.length &&
        cacheDepartamentosDisponibles.lista
    ) {
        return cacheDepartamentosDisponibles.lista;
    }

    const vistos = new Set();
    const lista = [];
    const agregar = (valor) => {
        const texto = String(valor ?? '').trim();
        if (!texto) return;
        const clave = normalizarTexto(texto);
        if (vistos.has(clave)) return;
        vistos.add(clave);
        lista.push(texto);
    };

    departamentos.forEach(agregar);

    const extras = new Map();
    movimientos.forEach((movimiento) => {
        const texto = String(movimiento?.departamento ?? '').trim();
        if (!texto) return;
        const clave = normalizarTexto(texto);
        if (!vistos.has(clave) && !extras.has(clave)) extras.set(clave, texto);
    });
    Array.from(extras.values())
        .sort((a, b) => a.localeCompare(b, 'es'))
        .forEach(agregar);
    cacheDepartamentosDisponibles = { movimientos, cantidad: movimientos.length, lista };
    return lista;
}

/** Devuelve los departamentos disponibles en formato {valor, texto} para los selectores. */
function obtenerOpcionesDepartamentos() {
    return obtenerDepartamentosDisponibles().map((departamento) => ({
        valor: departamento,
        texto: departamento
    }));
}

/** Genera las opciones HTML de un catálogo marcando la selección; conserva valores heredados fuera del catálogo. */
function crearOpcionesHtmlCatalogo(opciones, seleccionado) {
    const seleccion = seleccionado === undefined || seleccionado === null ? '' : String(seleccionado);
    let html = '';
    opciones.forEach(({ valor, texto }) => {
        const valorTexto = String(valor);
        html += `<option value="${escapeHtml(valorTexto)}"${valorTexto === seleccion ? ' selected' : ''}>${escapeHtml(texto)}</option>`;
    });
    if (seleccion && !opciones.some((opcion) => String(opcion.valor) === seleccion)) {
        html += `<option value="${escapeHtml(seleccion)}" selected>${escapeHtml(seleccion)}</option>`;
    }
    return html;
}

/** Reconstruye las opciones de un `<select>` desde un catálogo y conserva la selección actual. */
function renderizarCatalogoSelect(id, opciones, textoVacio = null) {
    const select = document.getElementById(id);
    if (!select) return;
    const seleccionPrevia = select.value;
    select.innerHTML = '';
    if (textoVacio !== null) select.appendChild(crearOpcionSelect('', textoVacio));
    opciones.forEach((opcion) => select.appendChild(crearOpcionSelect(opcion.valor, opcion.texto)));
    if (seleccionPrevia) restaurarValorSelect(select, seleccionPrevia);
}

/** Rellena los selectores de categorías, unidades y departamento de asignación desde el catálogo único de JS. */
function renderizarCatalogosEstaticos() {
    renderizarCatalogoSelect('filterCategory', obtenerOpcionesCategorias(), 'Todas las Categorías');
    renderizarCatalogoSelect('categoriaProducto', obtenerOpcionesCategorias(), 'Seleccione...');
    renderizarCatalogoSelect('filterMovCategoria', obtenerOpcionesCategorias(), 'Todas las Categorías');
    renderizarCatalogoSelect('reordenCategoria', obtenerOpcionesCategorias(), 'Todas las categorías');
    renderizarCatalogoSelect('unidadProducto', obtenerOpcionesUnidades(), 'Seleccione...');
    renderizarCatalogoSelect('departamentoAsignar', obtenerOpcionesDepartamentos(), 'Seleccione...');
}

/** Rellena el selector de departamento del formulario de asignación con los departamentos disponibles. */
function cargarDepartamentosAsignacion() {
    renderizarCatalogoSelect('departamentoAsignar', obtenerOpcionesDepartamentos(), 'Seleccione...');
}

/** Programa con debounce la búsqueda del inventario (sugerencias y tabla) para no redibujar en cada tecla. */
function programarBusquedaInventario() {
    if (temporizadorBusquedaInventario) clearTimeout(temporizadorBusquedaInventario);
    temporizadorBusquedaInventario = setTimeout(() => {
        temporizadorBusquedaInventario = null;
        const entrada = document.getElementById('searchProduct');
        if (entrada) mostrarSugerencias(entrada, 'productSuggestions', productos);
        actualizarTablaInventario();
    }, 200);
}

/** Cancela una búsqueda de inventario programada pendiente. */
function cancelarBusquedaInventarioProgramada() {
    if (temporizadorBusquedaInventario) {
        clearTimeout(temporizadorBusquedaInventario);
        temporizadorBusquedaInventario = null;
    }
}

// ============================================================================
// 4. LÓGICA DE PRODUCTOS Y STOCK
// ============================================================================

/** Devuelve el identificador estable de un producto para botones y atributos de la interfaz. */
function obtenerIdentificadorProducto(producto) {
    if (!producto) return '';
    if (producto.firebaseId !== undefined && producto.firebaseId !== null && producto.firebaseId !== '') {
        return String(producto.firebaseId);
    }
    if (producto.id !== undefined && producto.id !== null && producto.id !== '') return String(producto.id);
    return '';
}

/** Devuelve el identificador estable de un movimiento (doc.id de Firestore o id numérico heredado). */
function obtenerIdentificadorMovimiento(movimiento) {
    if (!movimiento) return '';
    if (movimiento.firebaseId !== undefined && movimiento.firebaseId !== null && movimiento.firebaseId !== '') {
        return String(movimiento.firebaseId);
    }
    if (movimiento.id !== undefined && movimiento.id !== null && movimiento.id !== '') return String(movimiento.id);
    return '';
}

/** Construye (y reutiliza mientras no cambien los datos) índices de productos por id, clave, nombre y código. */
function obtenerIndiceProductos() {
    if (
        cacheIndiceProductos.productos === productos &&
        cacheIndiceProductos.cantidad === productos.length
    ) {
        return cacheIndiceProductos;
    }
    const porId = new Map();
    const porClave = new Map();
    const porNombre = new Map();
    const porCodigo = new Map();
    const registrarUnaVez = (mapa, clave, producto) => {
        if (!mapa.has(clave)) mapa.set(clave, producto);
    };
    productos.forEach((p) => {
        if (!p) return;
        if (p.firebaseId !== undefined && p.firebaseId !== null && p.firebaseId !== '') {
            registrarUnaVez(porId, String(p.firebaseId), p);
        }
        if (p.id !== undefined && p.id !== null && p.id !== '') {
            registrarUnaVez(porId, String(p.id), p);
        }
        const clave = obtenerClaveProducto(p);
        if (clave) registrarUnaVez(porClave, clave, p);
        const nombre = normalizarTexto(p.nombre || '').trim();
        if (nombre) registrarUnaVez(porNombre, nombre, p);
        const codigo = normalizarTexto(p.codigo || '').trim();
        if (codigo) registrarUnaVez(porCodigo, codigo, p);
    });
    cacheIndiceProductos = { productos, cantidad: productos.length, porId, porClave, porNombre, porCodigo };
    return cacheIndiceProductos;
}

/** Construye (y reutiliza mientras no cambien los datos) el índice de movimientos por id. */
function obtenerIndiceMovimientos() {
    if (
        cacheIndiceMovimientos.movimientos === movimientos &&
        cacheIndiceMovimientos.cantidad === movimientos.length
    ) {
        return cacheIndiceMovimientos;
    }
    const porId = new Map();
    const registrarUnaVez = (clave, movimiento) => {
        if (!porId.has(clave)) porId.set(clave, movimiento);
    };
    movimientos.forEach((m) => {
        if (!m) return;
        if (m.firebaseId !== undefined && m.firebaseId !== null && m.firebaseId !== '') {
            registrarUnaVez(String(m.firebaseId), m);
        }
        if (m.id !== undefined && m.id !== null && m.id !== '') {
            registrarUnaVez(String(m.id), m);
        }
    });
    cacheIndiceMovimientos = { movimientos, cantidad: movimientos.length, porId };
    return cacheIndiceMovimientos;
}

/** Busca un producto por su id de Firestore o por su id numérico heredado (comparación segura entre tipos). */
function buscarProductoPorId(id) {
    if (id === undefined || id === null || id === '') return null;
    return obtenerIndiceProductos().porId.get(String(id)) || null;
}

/** Busca un producto por su código normalizado (sin distinguir mayúsculas ni tildes). */
function buscarProductoPorCodigo(codigo) {
    const clave = normalizarTexto(codigo || '').trim();
    if (!clave) return null;
    return obtenerIndiceProductos().porCodigo.get(clave) || null;
}

/** Busca un movimiento por su id de Firestore o por su id numérico heredado. */
function buscarMovimientoPorId(id) {
    if (id === undefined || id === null || id === '') return null;
    return obtenerIndiceMovimientos().porId.get(String(id)) || null;
}

/** Indica si un producto corresponde al id indicado, ya sea su doc.id de Firestore o su id numérico. */
function coincideIdProducto(producto, id) {
    if (!producto || id === undefined || id === null || id === '') return false;
    const buscado = String(id);
    return (
        (producto.firebaseId !== undefined && producto.firebaseId !== null && String(producto.firebaseId) === buscado) ||
        (producto.id !== undefined && producto.id !== null && String(producto.id) === buscado)
    );
}

/** Devuelve el valor que deben guardar los movimientos en `productoId` (id numérico si existe; si no, doc.id). */
function obtenerIdProductoParaMovimiento(producto) {
    if (!producto) return null;
    if (producto.id !== undefined && producto.id !== null && producto.id !== '') return producto.id;
    return producto.firebaseId ?? null;
}

/** Devuelve la clave única de un producto para agrupar movimientos, consumos y consolidados. */
function obtenerClaveProducto(producto) {
    if (!producto) return '';
    if (producto.firebaseId !== undefined && producto.firebaseId !== null && producto.firebaseId !== '') {
        return `fb:${String(producto.firebaseId)}`;
    }
    if (producto.id !== undefined && producto.id !== null && producto.id !== '') return `id:${String(producto.id)}`;
    return '';
}

/** Resuelve el producto actual de un movimiento. Primero busca por `productoId` (numérico o doc.id); si el movimiento es heredado y no tiene `productoId`, intenta por el nombre almacenado como respaldo. */
function obtenerProductoDeMovimiento(movimiento) {
    if (!movimiento) return null;
    const indice = obtenerIndiceProductos();
    const tieneProductoId =
        movimiento.productoId !== undefined && movimiento.productoId !== null && movimiento.productoId !== '';
    if (tieneProductoId) {
        return indice.porId.get(String(movimiento.productoId)) || null;
    }
    if (movimiento.producto) {
        const nombreNorm = normalizarTexto(movimiento.producto).trim();
        if (nombreNorm) return indice.porNombre.get(nombreNorm) || null;
    }
    return null;
}

/** Devuelve la clave de agrupación de un movimiento según el producto actual o los datos de respaldo. */
function obtenerClaveProductoMovimiento(movimiento) {
    if (!movimiento) return '';
    const producto = obtenerProductoDeMovimiento(movimiento);
    const claveProducto = obtenerClaveProducto(producto);
    if (claveProducto) return claveProducto;
    if (movimiento.productoId !== undefined && movimiento.productoId !== null && movimiento.productoId !== '') {
        return `ref:${String(movimiento.productoId)}`;
    }
    return `nombre:${normalizarTexto(movimiento.producto || '').trim()}`;
}

/** Devuelve el nombre actual del producto del movimiento o, si ya no existe, el nombre almacenado. */
function obtenerNombreProductoMovimiento(movimiento) {
    if (!movimiento) return '-';
    const producto = obtenerProductoDeMovimiento(movimiento);
    return producto ? producto.nombre : movimiento.producto || 'Producto eliminado';
}

/** Devuelve el código actual del producto del movimiento o '' si el producto ya no existe. */
function obtenerCodigoProductoMovimiento(movimiento) {
    const producto = obtenerProductoDeMovimiento(movimiento);
    return producto ? producto.codigo || '' : '';
}

/** Indica si un movimiento pertenece a un producto concreto comparando ids sin depender del tipo. */
function movimientoPerteneceAProducto(movimiento, producto) {
    if (!movimiento || !producto) return false;
    if (movimiento.productoId !== undefined && movimiento.productoId !== null && movimiento.productoId !== '') {
        if (coincideIdProducto(producto, movimiento.productoId)) return true;
    }
    return obtenerProductoDeMovimiento(movimiento) === producto;
}

/** Comprueba si un movimiento coincide con el filtro de producto (id de Firestore, id numérico o texto). */
function movimientoCoincideProducto(movimiento, filtroProducto) {
    if (!filtroProducto) return true;
    const filtro = String(filtroProducto);
    const producto = buscarProductoPorId(filtro);
    if (producto) return movimientoPerteneceAProducto(movimiento, producto);
    if (
        movimiento &&
        movimiento.productoId !== undefined &&
        movimiento.productoId !== null &&
        String(movimiento.productoId) === filtro
    ) {
        return true;
    }
    const termino = normalizarTexto(filtro).trim();
    if (!termino) return true;
    return (
        normalizarTexto(obtenerNombreProductoMovimiento(movimiento)).includes(termino) ||
        normalizarTexto(obtenerCodigoProductoMovimiento(movimiento)).includes(termino)
    );
}

/** Indica si la fecha/hora de un movimiento está dentro del rango local indicado (inclusive). */
function movimientoCoincideRangoFechas(movimiento, fechaInicio = '', fechaFin = '') {
    if (!fechaInicio && !fechaFin) return true;
    const fecha = parseFechaLocalSegura(movimiento?.fechaHora);
    if (!fecha) return false;

    if (fechaInicio) {
        const inicio = parseFechaLocalSegura(fechaInicio);
        if (!inicio) return false;
        inicio.setHours(0, 0, 0, 0);
        if (fecha < inicio) return false;
    }
    if (fechaFin) {
        const fin = parseFechaLocalSegura(fechaFin);
        if (!fin) return false;
        fin.setHours(23, 59, 59, 999);
        if (fecha > fin) return false;
    }
    return true;
}

/** Indica si un producto está activo (solo se considera inactivo cuando `activo` es `false`). */
function esProductoActivo(producto) {
    return !!producto && producto.activo !== false;
}

/** Convierte el stock guardado del producto a unidades totales reales (aplica BULTO o unidades por medida). */
function calcularUnidadesTotales(producto) {
    if (!producto) return 0;
    const unidadesPorMedida = Number(producto.unidadesPorMedida) || 1;
    const stockValue = parseFloat(producto.stock) || 0;
    const total =
        producto.unidad === 'BULTO'
            ? stockValue * (Number(producto.unidadesPorBulto) || 1)
            : stockValue * unidadesPorMedida;
    return redondearNumero(total, PRECISION_DECIMALES_STOCK);
}

/** Convierte unidades totales al valor de stock en la unidad del producto (operación inversa a calcularUnidadesTotales). */
function calcularStockDesdeUnidades(producto, unidadesTotales) {
    if (!producto) return 0;
    const unidadesPorMedida = Number(producto.unidadesPorMedida) || 1;
    let stock;
    if (producto.unidad === 'BULTO') {
        const unidadesPorBulto = Number(producto.unidadesPorBulto) || 1;
        if (unidadesPorBulto <= 0) return 0;
        stock = unidadesTotales / unidadesPorBulto;
    } else {
        if (unidadesPorMedida <= 0) return 0;
        stock = unidadesTotales / unidadesPorMedida;
    }
    return redondearNumero(stock, PRECISION_DECIMALES_STOCK);
}

/** Devuelve el stock mínimo del producto expresado en unidades totales. */
function obtenerStockMinimoUnidades(producto) {
    if (!producto) return 0;
    const stockMinimo = Number(producto.stockMinimo) || 0;
    const factor = producto.unidad === 'BULTO'
        ? Number(producto.unidadesPorBulto) || 1
        : Number(producto.unidadesPorMedida) || 1;
    return redondearNumero(stockMinimo * factor, PRECISION_DECIMALES_STOCK);
}

/** Devuelve un texto legible con la equivalencia de una cantidad en unidades según la unidad del producto. */
function obtenerEquivalencia(producto, cantidadUnidades) {
    const cantidad = Number(cantidadUnidades) || 0;
    if (!producto) return `${cantidad.toFixed(2)} unidades`;
    const unidadesPorMedida = Number(producto.unidadesPorMedida) || 1;

    if (producto.unidad === 'BULTO') {
        const unidadesPorBulto = Number(producto.unidadesPorBulto) || 1;
        const bultos = cantidad / unidadesPorBulto;
        return `${bultos.toFixed(2)} bulto(s) (${cantidad.toFixed(2)} und)`;
    } else {
        const cantidadMedida = cantidad / unidadesPorMedida;
        return `${cantidadMedida.toFixed(2)} ${producto.unidad} (${cantidad.toFixed(2)} und)`;
    }
}

/** Formatea el stock para mostrarlo: entero cuando es exacto y con dos decimales cuando tiene fracción. */
function formatearStockMostrado(producto) {
    if (!producto) return '0';
    const stockValue = parseFloat(producto.stock) || 0;
    if (Math.abs(stockValue % 1) > 0.001) {
        return stockValue.toFixed(2);
    }
    return stockValue.toString();
}

/**
 * Devuelve true si el movimiento suma stock (entrada, reposición o ajuste de entrada).
 * Los ajustes antiguos sin campo "direccion" se asumen como entrada (+).
 */
function movimientoSumaStock(movimiento) {
    if (!movimiento) return false;
    if (movimiento.tipo === 'entrada' || movimiento.tipo === 'reposicion') return true;
    if (movimiento.tipo === 'salida') return false;
    if (movimiento.tipo === 'ajuste') return movimiento.direccion !== 'salida';
    return false;
}

/** Devuelve la etiqueta legible del tipo de movimiento, incluyendo la dirección de los ajustes. */
function obtenerTextoMovimiento(movimiento) {
    if (!movimiento) return '-';
    if (movimiento.tipo === 'entrada') return 'Entrada';
    if (movimiento.tipo === 'salida') return 'Salida';
    if (movimiento.tipo === 'reposicion') return 'Reposición';
    if (movimiento.tipo === 'ajuste')
        return movimientoSumaStock(movimiento) ? 'Ajuste (Entrada +)' : 'Ajuste (Salida -)';
    return movimiento.tipo || '-';
}

/** Ordena movimientos cronológicamente por fecha local y, en caso de empate, por id ascendente. */
function compararMovimientosCronologico(a, b) {
    const diferenciaFecha = parseFechaLocal(a.fechaHora) - parseFechaLocal(b.fechaHora);
    if (diferenciaFecha !== 0) return diferenciaFecha;
    const diferenciaId = (Number(a.id) || 0) - (Number(b.id) || 0);
    if (diferenciaId !== 0) return diferenciaId;
    return String(a.firebaseId || '').localeCompare(String(b.firebaseId || ''));
}

/**
 * Calcula el stock antes y después de cada movimiento recorriendo el historial de cada producto
 * en orden cronológico. El cálculo se ancla al stock actual del producto (o al primer stockAntes
 * registrado si el producto ya no existe), de modo que siempre coincide con el inventario real.
 * El resultado se reutiliza mientras `movimientos` y `productos` no cambien.
 * @returns {Map<string|number, {antes: number, despues: number}>}
 */
function calcularHistorialStock() {
    if (
        cacheHistorialStock.movimientos === movimientos &&
        cacheHistorialStock.productos === productos &&
        cacheHistorialStock.historial
    ) {
        return cacheHistorialStock.historial;
    }

    const porProducto = new Map();
    movimientos.forEach((mov) => {
        const clave = obtenerClaveProductoMovimiento(mov);
        if (!porProducto.has(clave)) porProducto.set(clave, []);
        porProducto.get(clave).push(mov);
    });

    const historial = new Map();
    porProducto.forEach((lista) => {
        const ordenados = [...lista].sort(compararMovimientosCronologico);
        const producto = obtenerProductoDeMovimiento(ordenados[0]);
        const deltaTotal = ordenados.reduce(
            (suma, mov) => suma + (movimientoSumaStock(mov) ? 1 : -1) * (parseFloat(mov.cantidad) || 0),
            0
        );
        let stockAcumulado = producto
            ? calcularUnidadesTotales(producto) - deltaTotal
            : parseFloat(ordenados[0]?.stockAntes) || 0;
        ordenados.forEach((mov) => {
            const cantidad = parseFloat(mov.cantidad) || 0;
            const antes = stockAcumulado;
            stockAcumulado = movimientoSumaStock(mov) ? stockAcumulado + cantidad : stockAcumulado - cantidad;
            historial.set(obtenerIdentificadorMovimiento(mov), { antes, despues: stockAcumulado });
        });
    });

    cacheHistorialStock = { movimientos, productos, historial };
    return historial;
}

/**
 * Corrige en Firestore los campos stockAntes/stockDespues que hayan quedado desfasados
 * tras editar o eliminar movimientos, usando el historial cronológico calculado.
 */
async function sincronizarStockMovimientosGuardado() {
    const { writeBatch, doc } = window.firebaseFunctions;
    const db = window.firebaseDB;
    if (!db) return;
    if (sincronizacionHistorialEnCurso) {
        programarSincronizacionStockMovimientos();
        return;
    }

    const historial = calcularHistorialStock();
    const pendientes = [];

    movimientos.forEach((mov) => {
        const calculado = historial.get(obtenerIdentificadorMovimiento(mov));
        if (!mov.firebaseId || !calculado) return;
        const antes = redondearNumero(calculado.antes, PRECISION_DECIMALES_STOCK);
        const despues = redondearNumero(calculado.despues, PRECISION_DECIMALES_STOCK);
        const guardadoAntes = parseFloat(mov.stockAntes) || 0;
        const guardadoDespues = parseFloat(mov.stockDespues) || 0;
        if (Math.abs(guardadoAntes - antes) <= 0.0001 && Math.abs(guardadoDespues - despues) <= 0.0001) return;
        pendientes.push({ ref: doc(db, 'movimientos', mov.firebaseId), antes, despues });
    });

    if (pendientes.length === 0) return;

    sincronizacionHistorialEnCurso = true;
    try {
        // Firestore limita cada lote a 500 operaciones.
        for (let i = 0; i < pendientes.length; i += 450) {
            const batch = writeBatch(db);
            pendientes.slice(i, i + 450).forEach(({ ref, antes, despues }) => {
                batch.update(ref, { stockAntes: antes, stockDespues: despues });
            });
            await batch.commit();
        }
    } catch (error) {
        console.error('Error sincronizando stock de movimientos:', error);
    } finally {
        sincronizacionHistorialEnCurso = false;
    }
}

/** Programa la sincronización del historial cuando terminan de llegar los cambios en tiempo real. */
function programarSincronizacionStockMovimientos() {
    if (sincronizacionHistorialTimer) clearTimeout(sincronizacionHistorialTimer);
    sincronizacionHistorialTimer = setTimeout(() => {
        sincronizacionHistorialTimer = null;
        sincronizarStockMovimientosGuardado();
    }, 600);
}

/** Obtiene la categoría del producto asociado a un movimiento. */
function obtenerCategoriaMovimiento(mov) {
    const producto = obtenerProductoDeMovimiento(mov);
    return producto ? producto.categoria : '';
}

/** Devuelve el mayor id numérico entre los productos cargados localmente. */
function maxProductoIdLocal() {
    return productos.reduce((max, p) => Math.max(max, Number(p.id) || 0), 0);
}

/** Devuelve el mayor id numérico entre los movimientos cargados localmente. */
function maxMovimientoIdLocal() {
    return movimientos.reduce((max, m) => Math.max(max, Number(m.id) || 0), 0);
}

/** Calcula el siguiente id a usar combinando el contador de Firestore y el mayor id local. */
function calcularSiguienteId(counterSnapshot, maxLocal) {
    const valorContador = counterSnapshot.exists() ? Number(counterSnapshot.data().valor) || 0 : 0;
    return Math.max(valorContador, Number(maxLocal) || 0) + 1;
}

/**
 * Recorre los productos activos y calcula el total de unidades y cuántos están bajo su stock mínimo.
 * @returns {{activos: object[], totalUnidades: number, stockBajo: number}}
 */
function calcularResumenInventario() {
    if (
        cacheResumenInventario.productos === productos &&
        cacheResumenInventario.cantidad === productos.length &&
        cacheResumenInventario.resumen
    ) {
        return cacheResumenInventario.resumen;
    }
    const activos = productos.filter(esProductoActivo);
    let totalUnidades = 0;
    let stockBajo = 0;
    activos.forEach((p) => {
        const unidades = calcularUnidadesTotales(p);
        totalUnidades += unidades;
        if (unidades < obtenerStockMinimoUnidades(p)) stockBajo++;
    });
    const resumen = { activos, totalUnidades: redondearNumero(totalUnidades, PRECISION_DECIMALES_STOCK), stockBajo };
    cacheResumenInventario = { productos, cantidad: productos.length, resumen };
    return resumen;
}

// ============================================================================
// 5. CAPA DE DATOS (FIRESTORE)
// ============================================================================

/**
 * Espera a que Firestore esté disponible, habilita la caché offline, carga los datos,
 * inicializa contadores y listeners, y arranca la interfaz reflejando el estado real de conexión.
 */
async function initializeFirebase() {
    try {
        if (!(window.firebaseDB && window.firebaseFunctions)) {
            intentosInicializacionFirebase++;
            updateFirebaseStatus(false);
            if (intentosInicializacionFirebase <= MAX_INTENTOS_INICIALIZACION_FIREBASE) {
                setTimeout(initializeFirebase, 1000);
            } else {
                mostrarMensaje(
                    'No se pudo cargar Firebase. Verifique su conexión y pulse Sincronizar para reintentar.',
                    'error'
                );
                const tb = document.getElementById('inventarioTableBody');
                if (tb) {
                    tb.innerHTML =
                        '<tr><td colspan="10" style="text-align:center;padding:20px;">No se pudo conectar con Firebase. Pulse Sincronizar para reintentar.</td></tr>';
                }
            }
            return false;
        }
        intentosInicializacionFirebase = 0;
        console.log('Firebase inicializado');
        try {
            await enableIndexedDbPersistence(db);
        } catch (errorPersistencia) {
            console.warn(
                'No se pudo habilitar la caché offline de Firestore:',
                errorPersistencia?.code || errorPersistencia?.message || errorPersistencia
            );
        }

        const cargado = await loadInitialData();
        const usaCache = cargado && ultimaCargaFirestoreDesdeCache;
        // Si los datos cargaron (desde red O desde caché), la app FUNCIONA → estado Conectado (verde).
        // El flag de caché solo sirve para mensaje informativo, NO para el color del badge.
        conexionFirebaseConfirmada = cargado;
        updateFirebaseStatus(cargado);
        setupRealtimeListeners();
        inicializarSistema();
        // Los contadores se preparan en segundo plano: no bloquean el primer dibujo de la interfaz.
        if (cargado) inicializarContadores();

        if (!cargado) {
            mostrarMensaje('No se pudieron cargar los datos de Firebase. Use Sincronizar para reintentar.', 'warning');
        } else if (usaCache) {
            mostrarMensaje('Datos cargados desde caché local (modo offline)', 'info');
        }
        return true;
    } catch (error) {
        console.error('Error Firebase:', error);
        conexionFirebaseConfirmada = false;
        updateFirebaseStatus(false);
        return false;
    }
}

/** Carga productos y movimientos desde Firestore en la lectura inicial (sin orderBy para no excluir documentos heredados). */
async function loadInitialData() {
    try {
        isLoading = true;
        ultimaCargaFirestoreDesdeCache = false;
        const { getDocs, collection } = window.firebaseFunctions;
        const db = window.firebaseDB;

        // Se leen las dos colecciones en paralelo para ahorrar un viaje de red en cada carga.
        const [productosSnapshot, movimientosSnapshot] = await Promise.all([
            getDocs(collection(db, 'productos')),
            getDocs(collection(db, 'movimientos'))
        ]);
        productos = [];
        productosSnapshot.forEach((doc) => {
            productos.push(normalizarProducto(doc.data(), doc.id));
        });

        movimientos = [];
        movimientosSnapshot.forEach((doc) => {
            movimientos.push({ ...doc.data(), firebaseId: doc.id });
        });

        ultimaCargaFirestoreDesdeCache = Boolean(
            productosSnapshot.metadata?.fromCache || movimientosSnapshot.metadata?.fromCache
        );
        console.log(`Datos cargados: ${productos.length} productos, ${movimientos.length} movimientos`);
        return true;
    } catch (error) {
        console.error('Error cargando datos:', error);
        return false;
    } finally {
        isLoading = false;
    }
}

/** Crea en Firestore los contadores de productos y movimientos si aún no existen. */
async function inicializarContadores() {
    try {
        const { doc, runTransaction } = window.firebaseFunctions;
        const db = window.firebaseDB;
        const maxProductos = maxProductoIdLocal();
        const maxMovimientos = maxMovimientoIdLocal();
        await runTransaction(db, async (transaction) => {
            const productoRef = doc(db, 'contadores', 'productos');
            const movimientoRef = doc(db, 'contadores', 'movimientos');
            const productoSnap = await transaction.get(productoRef);
            const movimientoSnap = await transaction.get(movimientoRef);
            if (!productoSnap.exists()) transaction.set(productoRef, { valor: maxProductos });
            if (!movimientoSnap.exists()) transaction.set(movimientoRef, { valor: maxMovimientos });
        });
    } catch (error) {
        console.error('Error inicializando contadores:', error);
    }
}

/**
 * Vigila el estado real de conexión con Firestore mediante el documento `.info/connected`
 * y los eventos online/offline del navegador.
 */
function configurarEstadoConexionFirebase() {
    try {
        const { onSnapshot, doc } = window.firebaseFunctions;
        const db = window.firebaseDB;
        if (typeof onSnapshot === 'function' && typeof doc === 'function' && db) {
            const refConexion = doc(db, '.info/connected');
            if (refConexion) {
                onSnapshot(
                    refConexion,
                    (snapshot) => {
                        const conectado = snapshot?.data?.()?.connected === true;
                        if (conectado) {
                            conexionFirebaseConfirmada = true;
                            updateFirebaseStatus(true);
                        } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                            // El primer snapshot de .info/connected suele llegar como false mientras
                            // se completa el handshake; solo se marca rojo si realmente no hay internet.
                            conexionFirebaseConfirmada = false;
                            updateFirebaseStatus(false);
                        }
                    },
                    (error) => console.warn('No se pudo leer el estado de conexión de Firestore:', error)
                );
            }
        }
    } catch (error) {
        console.warn('No se pudo configurar el estado de conexión de Firestore:', error);
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('offline', () => {
            conexionFirebaseConfirmada = false;
            updateFirebaseStatus(false);
            mostrarMensaje('Sin conexión a internet. Los cambios se sincronizarán al reconectar.', 'warning');
        });
        window.addEventListener('online', () => {
            mostrarMensaje('Conexión restablecida. Sincronizando datos con Firebase...', 'success');
            syncData();
        });
    }
}

/** Temporizador que agrupa varias notificaciones de Firestore en un solo redibujado. */
let actualizacionInterfazTimer = null;

/** Redibuja todas las vistas que dependen de productos y movimientos con los datos actuales. */
function actualizarInterfazConDatos() {
    actualizarTablaInventario();
    cargarProductosAsignacion();
    cargarProductosEnFiltroMovimiento();
    cargarDepartamentosAsignacion();
    cargarDepartamentosFiltros();
    cargarDepartamentosEnSelectDepto();
    cargarFiltrosSolicitudes();
    actualizarTablaMovimientos();
    actualizarEstadisticas();
    actualizarDashboard();
    verificarStockBajo();
    actualizarSolicitudes();
    actualizarReorden();
    cargarConsolidado(false);
    if (document.getElementById('consolidado-depto')?.classList.contains('active')) {
        actualizarConsolidadoDepartamento(false);
    }
    programarSincronizacionStockMovimientos();
}

/**
 * Programa un único redibujado aunque lleguen varios cambios seguidos
 * (por ejemplo, productos y movimientos a la vez). El resultado final en pantalla es el mismo.
 */
function programarActualizacionInterfaz() {
    if (actualizacionInterfazTimer) clearTimeout(actualizacionInterfazTimer);
    actualizacionInterfazTimer = setTimeout(() => {
        actualizacionInterfazTimer = null;
        actualizarInterfazConDatos();
    }, 200);
}

/** Suscribe listeners en tiempo real para productos y movimientos y refresca la interfaz ante cambios. */
function setupRealtimeListeners() {
    try {
        const { onSnapshot, collection } = window.firebaseFunctions;
        const db = window.firebaseDB;

        configurarEstadoConexionFirebase();

        const actualizarEstadoSegunSnapshot = (snapshot) => {
            const desdeCache = Boolean(snapshot?.metadata?.fromCache);
            if (!desdeCache) {
                conexionFirebaseConfirmada = true;
                updateFirebaseStatus(true);
            } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                // Un snapshot de caché no significa estar desconectado: Firestore persistido
                // entrega caché primero y red después. Solo se marca rojo si no hay internet real.
                updateFirebaseStatus(false);
            }
        };
        const manejarErrorListener = (nombre) => (error) => {
            console.error(`Error listener ${nombre}:`, error);
            conexionFirebaseConfirmada = false;
            updateFirebaseStatus(false);
            mostrarMensaje('Se perdió la conexión con Firebase. Los datos podrían no estar actualizados.', 'warning');
        };

        onSnapshot(
            collection(db, 'productos'),
            (snapshot) => {
                actualizarEstadoSegunSnapshot(snapshot);
                if (isLoading) return;
                const nuevosProductos = [];
                snapshot.forEach((doc) => {
                    nuevosProductos.push(normalizarProducto(doc.data(), doc.id));
                });
                productos = nuevosProductos;
                programarActualizacionInterfaz();
            },
            manejarErrorListener('productos')
        );

        onSnapshot(
            collection(db, 'movimientos'),
            (snapshot) => {
                actualizarEstadoSegunSnapshot(snapshot);
                if (isLoading) return;
                const nuevosMovimientos = [];
                snapshot.forEach((doc) => {
                    nuevosMovimientos.push({ ...doc.data(), firebaseId: doc.id });
                });
                movimientos = nuevosMovimientos;
                programarActualizacionInterfaz();
            },
            manejarErrorListener('movimientos')
        );
    } catch (error) {
        console.error('Error configurando listeners:', error);
        updateFirebaseStatus(false);
    }
}

/** Actualiza un documento de producto en Firestore; muestra un mensaje de error si la operación falla. */
async function updateProductInFirebase(firebaseId, updates) {
    try {
        const { updateDoc, doc } = window.firebaseFunctions;
        const db = window.firebaseDB;
        await updateDoc(doc(db, 'productos', firebaseId), updates);
        return true;
    } catch (error) {
        console.error('Error actualizando producto:', error);
        mostrarMensaje('Error al actualizar: ' + error.message, 'error');
        return false;
    }
}

/** Refleja en la cabecera y el pie el estado de conexión con Firebase (conectado/sin conexión). */
function updateFirebaseStatus(isConnected) {
    const conectado = Boolean(isConnected);
    const statusElement = document.getElementById('firebaseStatus');
    const statusText = document.getElementById('firebaseStatusText');
    const connectionStatus = document.getElementById('firebaseConnectionStatus');

    if (statusElement) {
        statusElement.style.display = 'flex';
        if (conectado) statusElement.classList.remove('offline');
        else statusElement.classList.add('offline');
    }
    if (statusText) statusText.textContent = conectado ? 'Conectado a Firebase' : 'Sin conexión con Firebase';
    if (connectionStatus) {
        connectionStatus.textContent = conectado ? 'Conectado' : 'Sin conexión';
        connectionStatus.style.color = conectado ? '#27ae60' : '#e74c3c';
    }
}

/** Recarga todos los datos desde Firestore, reajusta los contadores y vuelve a dibujar la interfaz. */
async function syncData() {
    mostrarLoading(true);
    try {
        const cargado = await loadInitialData();
        if (!cargado) {
            conexionFirebaseConfirmada = false;
            updateFirebaseStatus(false);
            mostrarMensaje('No se pudo sincronizar con Firebase. Verifique su conexión e intente nuevamente.', 'error');
            return;
        }

        const usaCache = ultimaCargaFirestoreDesdeCache;
        conexionFirebaseConfirmada = !usaCache;
        if (!usaCache) await inicializarContadores();
        actualizarTablaInventario();
        actualizarTablaMovimientos();
        cargarProductosAsignacion();
        cargarProductosEnFiltroMovimiento();
        cargarDepartamentosAsignacion();
        cargarDepartamentosFiltros();
        cargarDepartamentosEnSelectDepto();
        cargarFiltrosSolicitudes();
        actualizarEstadisticas();
        actualizarDashboard();
        verificarStockBajo();
        actualizarSolicitudes();
        actualizarReorden();
        cargarConsolidado(false);
        if (document.getElementById('consolidado-depto')?.classList.contains('active')) {
            actualizarConsolidadoDepartamento(false);
        }

        if (usaCache) {
            updateFirebaseStatus(false);
            mostrarMensaje('Sin conexión: se muestran los últimos datos guardados en la caché local', 'warning');
        } else {
            updateFirebaseStatus(true);
            mostrarMensaje('Datos sincronizados correctamente', 'success');
        }
    } catch (error) {
        console.error('Error sincronizando:', error);
        mostrarMensaje('Error al sincronizar: ' + (error.message || 'intente nuevamente'), 'error');
        updateFirebaseStatus(false);
    } finally {
        mostrarLoading(false);
    }
}

// ============================================================================
// 6. INTERFAZ GENERAL Y NAVEGACIÓN
// ============================================================================

/** Abre o cierra el menú lateral en pantallas móviles y lo cierra al elegir una sección. */
function configurarMenuMovil() {
    const menuToggle = document.getElementById('main-menu');
    const menuLinks = document.getElementById('menu-links');
    if (!menuToggle || !menuLinks) return;

    menuToggle.addEventListener('click', () => {
        const abierto = menuLinks.classList.toggle('is-open');
        menuToggle.setAttribute('aria-expanded', String(abierto));
    });

    menuLinks.querySelectorAll('.menu-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (window.innerWidth <= 768) {
                menuLinks.classList.remove('is-open');
                menuToggle.setAttribute('aria-expanded', 'false');
            }
        });
    });
}

/** Indica si una sección está visible; si el contenedor no existe (pruebas/entornos parciales) no bloquea el render. */
function esSeccionVisible(sectionId) {
    const seccion = document.getElementById(sectionId);
    if (!seccion) return true;
    if (typeof seccion.classList?.contains !== 'function') return true;
    return seccion.classList.contains('active');
}

/** Activa la sección solicitada, marca su botón en el menú y carga los datos propios de esa sección. */
function mostrarSeccion(sectionId) {
    document.querySelectorAll('.content-section').forEach((section) => {
        section.classList.remove('active');
    });
    const seccion = document.getElementById(sectionId);
    if (seccion) seccion.classList.add('active');

    document.querySelectorAll('.menu-btn').forEach((btn) => {
        btn.classList.remove('active');
        if (btn.getAttribute('data-section') === sectionId) btn.classList.add('active');
    });

    if (sectionId === 'dashboard') {
        actualizarDashboard();
    }
    if (sectionId === 'inventario') {
        actualizarTablaInventario();
    }
    if (sectionId === 'movimientos') {
        actualizarTablaMovimientos();
    }
    if (sectionId === 'solicitudes') {
        cargarFiltrosSolicitudes();
        actualizarSolicitudes();
        const solicitudesSalida = movimientos.filter((m) => m.tipo === 'salida');
        const demoBanner = document.getElementById('demoBanner');
        if (demoBanner) {
            demoBanner.style.display = solicitudesSalida.length === 0 ? 'block' : 'none';
        }
    }
    if (sectionId === 'consolidado') {
        cargarConsolidado(false);
    }
    if (sectionId === 'consolidado-depto') {
        cargarDepartamentosEnSelectDepto();
        actualizarConsolidadoDepartamento(false);
    }
    if (sectionId === 'reorden') {
        actualizarReorden();
    }
}

/** Actualiza el reloj de la cabecera con la fecha y hora local. */
function actualizarFechaHora() {
    const n = new Date();
    const dt = document.getElementById('currentDateTime');
    if (dt)
        dt.textContent = n.toLocaleDateString('es-ES', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
}

/** Devuelve los elementos enfocables visibles dentro de un contenedor (para el foco atrapado de modales). */
function obtenerElementosEnfocablesModal(contenedor) {
    if (!contenedor) return [];
    const selector =
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(contenedor.querySelectorAll(selector)).filter(
        (el) => el.offsetParent !== null || el.getClientRects?.().length > 0
    );
}

/** Abre un modal accesible, guarda el foco previo y enfoca el primer control útil. */
function abrirModal(id, selectorFoco = null) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (!modalActivoId) elementoFocoAntesModal = document.activeElement || null;
    modalActivoId = id;
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');

    const focoPreferido = selectorFoco ? modal.querySelector(selectorFoco) : null;
    const enfocables = obtenerElementosEnfocablesModal(modal);
    const destino = focoPreferido || enfocables[0] || modal.querySelector('.modal-content');
    if (destino && typeof destino.focus === 'function') {
        try {
            destino.focus();
        } catch (error) {
            console.warn('No se pudo enfocar el modal:', error);
        }
    }
}

/** Limpia los campos del modal de ajuste de stock para que no conserve valores de una apertura anterior. */
function restablecerFormularioAjusteStock() {
    const formulario = document.getElementById('adjustStockForm');
    if (formulario && typeof formulario.reset === 'function') formulario.reset();
    const tipo = document.getElementById('adjustType');
    const cantidad = document.getElementById('adjustQuantity');
    const motivo = document.getElementById('adjustReason');
    if (tipo) tipo.value = 'entrada';
    if (cantidad) cantidad.value = '';
    if (motivo) motivo.value = '';
}

/** Cierra todos los modales abiertos, limpia los ids de edición y devuelve el foco al elemento previo. */
function cerrarModal() {
    restablecerFormularioAjusteStock();
    ['editModal', 'confirmModal', 'adjustModal', 'editMovModal', 'confirmMovModal'].forEach((id) => {
        const m = document.getElementById(id);
        if (m) {
            m.style.display = 'none';
            m.setAttribute('aria-hidden', 'true');
        }
    });
    currentEditId = currentAdjustId = currentMovEditId = null;
    modalActivoId = null;

    const focoPrevio = elementoFocoAntesModal;
    elementoFocoAntesModal = null;
    if (focoPrevio && typeof focoPrevio.focus === 'function' && (!document.contains || document.contains(focoPrevio))) {
        try {
            focoPrevio.focus();
        } catch (error) {
            console.warn('No se pudo restaurar el foco:', error);
        }
    }
}

/** Gestiona Escape para cerrar el modal activo y Tab/Shift+Tab para mantener el foco dentro de él. */
function manejarTecladoModales(e) {
    if (!modalActivoId) return;
    const modal = document.getElementById(modalActivoId);
    if (!modal || modal.style.display === 'none') {
        modalActivoId = null;
        return;
    }

    if (e.key === 'Escape') {
        e.preventDefault();
        cerrarModal();
        return;
    }
    if (e.key !== 'Tab') return;

    const enfocables = obtenerElementosEnfocablesModal(modal);
    if (enfocables.length === 0) {
        e.preventDefault();
        return;
    }
    const primero = enfocables[0];
    const ultimo = enfocables[enfocables.length - 1];
    if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
    }
}

// ============================================================================
// 7. INVENTARIO, ESTADÍSTICAS Y EXPORTACIONES GENERALES
// ============================================================================

/** Filtra y dibuja la tabla de inventario según búsqueda, categoría, nivel de stock y estado activo/inactivo. */
function actualizarTablaInventario() {
    const tb = document.getElementById('inventarioTableBody');
    if (!tb) return;
    const totalEl = document.getElementById('totalProducts');
    if (totalEl) totalEl.textContent = productos.filter(esProductoActivo).length;
    if (!esSeccionVisible('inventario')) return;
    const terminoBusqueda = document.getElementById('searchProduct')?.value || '';
    const fc = document.getElementById('filterCategory')?.value || '';
    const fs = document.getElementById('filterStock')?.value || '';
    const fa = document.getElementById('filterActivo')?.value || 'activos';

    const pf = productos.filter((p) => {
            const coincideBusqueda = productoCoincideBusqueda(p, terminoBusqueda);
            const coincideCategoria = fc === '' || p.categoria === fc;
            const coincideActivo = fa === 'todos' || (fa === 'activos' ? esProductoActivo(p) : !esProductoActivo(p));
            if (!coincideBusqueda || !coincideCategoria || !coincideActivo) return false;

            const ut = calcularUnidadesTotales(p);
            const smu = obtenerStockMinimoUnidades(p);
            if (fs === 'low') return ut < smu;
            if (fs === 'normal') return ut >= smu && ut < smu * 2;
            if (fs === 'alto') return ut >= smu * 2;
            return true;
        });

    pf.sort((a, b) =>
        a.categoria === b.categoria
            ? String(a.nombre || '').localeCompare(String(b.nombre || ''))
            : String(a.categoria || '').localeCompare(String(b.categoria || ''))
    );
    tb.innerHTML = '';
    const totalProductsEl = document.getElementById('totalProducts');
    if (totalProductsEl) totalProductsEl.textContent = productos.filter(esProductoActivo).length;
    if (pf.length === 0) {
        tb.innerHTML = '<tr><td colspan="10" style="text-align:center;padding:20px;">No hay productos</td></tr>';
        return;
    }

    pf.forEach((p) => {
        const codigo = String(p.codigo || '');
        const cn = codigo.split('-')[1] || p.firebaseId || p.id || '-';
        const idProducto = escapeHtml(obtenerIdentificadorProducto(p));
        const ut = calcularUnidadesTotales(p);
        const smu = obtenerStockMinimoUnidades(p);
        const smt = obtenerEquivalencia(p, smu);
        const sm = formatearStockMostrado(p);
        const activo = esProductoActivo(p);

        let textoEstado;
        let indicadorEstado;
        if (!activo) {
            textoEstado = 'Desactivado';
            indicadorEstado = '<span class="stock-indicator stock-inactive"></span>';
        } else if (ut < smu) {
            textoEstado = 'Stock Bajo';
            indicadorEstado = '<span class="stock-indicator stock-low"></span>';
        } else if (ut < smu * 2) {
            textoEstado = 'Stock Normal';
            indicadorEstado = '<span class="stock-indicator stock-medium"></span>';
        } else {
            textoEstado = 'Stock Alto';
            indicadorEstado = '<span class="stock-indicator stock-high"></span>';
        }

        const cnb = CATEGORIAS_TEXTO[p.categoria] || p.categoria;
        const cc = obtenerClaseBadgeCategoria(p.categoria);
        const iu =
            p.unidad === 'BULTO'
                ? `${sm} ${p.unidad} (${p.unidadesPorBulto || 1} und/bulto)`
                : `${sm} ${p.unidad} (${p.unidadesPorMedida || 1} und/${p.unidad === 'CAJAS' ? 'caja' : p.unidad === 'PAQ' ? 'paquete' : p.unidad})`;

        const acciones = activo
            ? [
                  `<button class="btn-action btn-edit" data-id="${idProducto}"><i class="fas fa-edit"></i> Editar</button>`,
                  `<button class="btn-action btn-assign" data-id="${idProducto}"><i class="fas fa-hand-holding"></i> Asignar</button>`,
                  `<button class="btn-action btn-adjust" data-id="${idProducto}"><i class="fas fa-adjust"></i> Ajustar</button>`,
                  `<button class="btn-action btn-reposition" data-id="${idProducto}"><i class="fas fa-boxes"></i> Reponer</button>`,
                  `<button class="btn-action btn-delete" data-id="${idProducto}"><i class="fas fa-ban"></i> Desactivar</button>`
              ].join('')
            : `<button class="btn-action btn-reactivate" data-id="${idProducto}"><i class="fas fa-undo"></i> Reactivar</button>`;
        const ultimaActualizacion = p.updatedAt
            ? formatearFechaHora(p.updatedAt)
            : p.createdAt
              ? formatearFechaHora(p.createdAt)
              : '-';

        const row = tb.insertRow();
        if (!activo) row.classList.add('row-inactive');
        row.innerHTML = `
            <td><strong>${escapeHtml(cn)}</strong></td>
            <td>
                <div>${escapeHtml(p.nombre)}</div>
                <div class="unit-info">Código: ${escapeHtml(codigo)}</div>
            </td>
            <td><span class="badge ${cc}">${escapeHtml(cnb)}</span></td>
            <td>
                <div>${escapeHtml(iu)}</div>
                <div class="unit-info">${ut.toFixed(2)} und totales</div>
            </td>
            <td>${ut.toFixed(2)} und</td>
            <td>${escapeHtml(p.unidad)}</td>
            <td>${escapeHtml(smt)}</td>
            <td>${indicadorEstado} ${escapeHtml(textoEstado)}</td>
            <td>${escapeHtml(ultimaActualizacion)}</td>
            <td><div class="action-buttons">${acciones}</div></td>
        `;
    });

    document
        .querySelectorAll('.btn-edit')
        .forEach((b) => b.addEventListener('click', () => editarProducto(b.dataset.id)));
    document
        .querySelectorAll('.btn-assign')
        .forEach((b) => b.addEventListener('click', () => irAAsignacion(b.dataset.id)));
    document
        .querySelectorAll('.btn-adjust')
        .forEach((b) => b.addEventListener('click', () => ajustarStock(b.dataset.id)));
    document
        .querySelectorAll('.btn-reposition')
        .forEach((b) => b.addEventListener('click', () => irAReposicion(b.dataset.id)));
    document
        .querySelectorAll('.btn-delete')
        .forEach((b) => b.addEventListener('click', () => confirmarDesactivacion(b.dataset.id)));
    document
        .querySelectorAll('.btn-reactivate')
        .forEach((b) => b.addEventListener('click', () => reactivarProducto(b.dataset.id)));
}

/** Restablece los filtros del inventario (el estado vuelve a "activos") y refresca la tabla. */
function limpiarFiltrosInventario() {
    cancelarBusquedaInventarioProgramada();
    document.getElementById('searchProduct').value = '';
    document.getElementById('filterCategory').value = '';
    document.getElementById('filterStock').value = '';
    const filtroActivo = document.getElementById('filterActivo');
    if (filtroActivo) filtroActivo.value = 'activos';
    actualizarTablaInventario();
}

/** Actualiza las tarjetas de estadísticas generales: stock bajo, asignaciones de hoy y unidades totales. */
function actualizarEstadisticas() {
    const { stockBajo, totalUnidades } = calcularResumenInventario();

    const lowStockEl = document.getElementById('lowStockCount');
    if (lowStockEl) lowStockEl.textContent = stockBajo;

    const hoy = fechaHoyLocal();
    const asignacionesHoy = movimientos.filter(
        (m) => m.fechaHora && m.fechaHora.startsWith(hoy) && m.tipo === 'salida'
    ).length;
    const todayEl = document.getElementById('todayAssignments');
    if (todayEl) todayEl.textContent = asignacionesHoy;

    const totalEl = document.getElementById('totalStock');
    if (totalEl) totalEl.textContent = totalUnidades.toLocaleString();
}

/** Actualiza las tarjetas del panel principal, incluido el total de asignaciones del mes. */
function actualizarDashboard() {
    if (!esSeccionVisible('dashboard')) return;
    const { activos, stockBajo, totalUnidades } = calcularResumenInventario();

    document.getElementById('dashboardTotalProducts').textContent = activos.length;
    document.getElementById('dashboardLowStock').textContent = stockBajo;
    document.getElementById('dashboardTotalUnits').textContent = totalUnidades.toLocaleString();

    const hoy = new Date();
    const mesActual = hoy.getMonth() + 1;
    const anioActual = hoy.getFullYear();
    const asignacionesMes = movimientos.filter((m) => {
        if (m.tipo !== 'salida' || !m.fechaHora) return false;
        const fecha = parseFechaLocal(m.fechaHora);
        return fecha.getMonth() + 1 === mesActual && fecha.getFullYear() === anioActual;
    }).length;
    document.getElementById('dashboardTotalAssignments').textContent = asignacionesMes;
    const hoyStr = fechaHoyLocal();
    const asignacionesHoy = movimientos.filter(
    (m) => m.fechaHora && m.fechaHora.startsWith(hoyStr) && m.tipo === 'salida').length;
    const todayDashEl = document.getElementById('dashboardTodayAssignments');
    if (todayDashEl) todayDashEl.textContent = asignacionesHoy;
}

/** Muestra u oculta la alerta superior cuando hay productos activos con stock bajo. */
function verificarStockBajo() {
    const { stockBajo } = calcularResumenInventario();
    const alerta = document.getElementById('stockAlert');
    if (!alerta) return;
    if (stockBajo > 0) {
        alerta.classList.add('show');
        const msg = document.getElementById('alertMessage');
        if (msg) msg.textContent = `Hay ${stockBajo} producto(s) con stock bajo.`;
    } else {
        alerta.classList.remove('show');
    }
}

/** Exporta a PDF el inventario de productos activos con su estado de stock. */
function exportarPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');
    doc.setFontSize(16);
    doc.text('Reporte de Inventario', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, 23);

    const { activos, stockBajo, totalUnidades } = calcularResumenInventario();
    doc.text(
        `Total productos: ${activos.length} | Stock bajo: ${stockBajo} | Unidades totales: ${totalUnidades.toFixed(2)}`,
        14,
        33
    );

    const td = activos.map((p) => [
        String(p.codigo || '').split('-')[1] || p.firebaseId || p.id || '-',
        p.codigo,
        p.nombre,
        CATEGORIAS_TEXTO[p.categoria] || p.categoria,
        `${formatearStockMostrado(p)} ${p.unidad}`,
        calcularUnidadesTotales(p).toFixed(2),
        calcularUnidadesTotales(p) < obtenerStockMinimoUnidades(p) ? 'Bajo' : 'Normal',
        p.updatedAt ? formatearFechaHora(p.updatedAt) : '-'
    ]);
    doc.autoTable({
        head: [['#', 'Código', 'Producto', 'Categoría', 'Stock', 'Unidades', 'Estado', 'Última Actualización']],
        body: td,
        startY: 40,
        headStyles: { fillColor: [52, 152, 219] }
    });
    doc.save(`inventario-${fechaHoyLocal()}.pdf`);
}

/** Exporta a Excel el inventario activo y todos los movimientos en dos hojas. */
function exportarExcel() {
    const wb = XLSX.utils.book_new();
    const pd = productos
        .filter(esProductoActivo)
        .map((p) => ({
            Código: p.codigo,
            Producto: p.nombre,
            Categoría: CATEGORIAS_TEXTO[p.categoria] || p.categoria,
            Stock: `${formatearStockMostrado(p)} ${p.unidad}`,
            UnidadesTotales: calcularUnidadesTotales(p).toFixed(2),
            StockMínimo: `${p.stockMinimo} ${p.unidad}`,
            Estado: calcularUnidadesTotales(p) < obtenerStockMinimoUnidades(p) ? 'BAJO' : 'NORMAL'
        }));
    const md = movimientos.map((m) => ({
        Fecha: m.fechaHora || '',
        Tipo: obtenerTextoMovimiento(m),
        Producto: obtenerNombreProductoMovimiento(m),
        Cantidad: typeof m.cantidad === 'number' ? m.cantidad.toFixed(2) : m.cantidad || '0',
        Departamento: m.departamento || '',
        Usuario: m.usuario || '',
        Observaciones: m.observaciones || ''
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pd), 'Inventario');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(md), 'Movimientos');
    XLSX.writeFile(wb, `inventario-completo-${fechaHoyLocal()}.xlsx`);
}

// ============================================================================
// 8. PRODUCTOS
// ============================================================================

/** Muestra u oculta los campos de configuración (unidades por bulto o por medida) según la unidad elegida. */
function manejarCambioUnidad() {
    const selectUnidad = document.getElementById('unidadProducto');
    if (!selectUnidad) return;
    const u = selectUnidad.value;
    const bg = document.getElementById('bultoConfigGroup');
    const ug = document.getElementById('unidadesPorMedidaGroup');
    const ue = document.getElementById('unidadExplicacion');

    if (u === 'BULTO') {
        if (bg) bg.style.display = 'flex';
        if (ug) ug.style.display = 'none';
        if (ue) ue.textContent = 'Ej: 48 unidades por bulto';
    } else if (u === 'CAJAS') {
        if (bg) bg.style.display = 'none';
        if (ug) ug.style.display = 'flex';
        if (ue) ue.textContent = 'Ej: 24 unidades por caja';
    } else if (u === 'PAQ') {
        if (bg) bg.style.display = 'none';
        if (ug) ug.style.display = 'flex';
        if (ue) ue.textContent = 'Ej: 100 unidades por paquete';
    } else {
        if (bg) bg.style.display = 'none';
        if (ug) ug.style.display = 'flex';
        if (ue) ue.textContent = 'Ej: 1 unidad = 1 artículo';
    }
    actualizarEtiquetaStockProducto();
}

/** Indica en la etiqueta y ayuda del campo de stock la unidad de medida en que se debe ingresar la cantidad. */
function actualizarEtiquetaStockProducto() {
    const unidad = document.getElementById('unidadProducto')?.value || '';
    const etiqueta = document.getElementById('stockInicialLabel');
    const ayuda = document.getElementById('stockInicialAyuda');
    const esReposicion = modoFormularioProducto === 'reposicion';
    const nombreUnidad = unidad ? obtenerTextoUnidad(unidad) : '';

    if (etiqueta) {
        if (esReposicion) {
            etiqueta.textContent = nombreUnidad
                ? `Cantidad a Reponer (en ${nombreUnidad}) *`
                : 'Cantidad a Reponer *';
        } else {
            etiqueta.textContent = nombreUnidad ? `Stock a Agregar (en ${nombreUnidad}) *` : 'Stock a Agregar *';
        }
    }
    if (!ayuda) return;
    if (!unidad) {
        ayuda.textContent = 'Seleccione la unidad de medida para indicar en qué unidad se ingresa la cantidad.';
        return;
    }
    const equivalencia =
        unidad === 'BULTO'
            ? `1 ${obtenerTextoUnidad('BULTO', true)} = ${
                  parseInt(document.getElementById('unidadesPorBulto')?.value, 10) || 1
              } unidades`
            : `1 ${obtenerTextoUnidad(unidad, true)} = ${
                  parseInt(document.getElementById('unidadesPorMedida')?.value, 10) || 1
              } unidades`;
    ayuda.textContent = `Ingrese la cantidad en ${nombreUnidad} (${equivalencia}).`;
}

/** Activa el modo nuevo o reposición del formulario de producto y bloquea los campos que no aplican al reponer. */
function establecerModoFormularioProducto(modo) {
    modoFormularioProducto = modo === 'reposicion' ? 'reposicion' : 'nuevo';
    const esReposicion = modoFormularioProducto === 'reposicion';

    // En reposición solo se usan código, cantidad y motivo; el resto de datos se edita desde el modal de edición.
    ['nombreProducto', 'categoriaProducto', 'unidadProducto', 'stockMinimo', 'unidadesPorMedida', 'unidadesPorBulto'].forEach(
        (id) => {
            const campo = document.getElementById(id);
            if (campo) campo.disabled = esReposicion;
        }
    );

    const botonGuardar = document.getElementById('saveProductBtn');
    const botonReponer = document.getElementById('repositionBtn');
    if (botonGuardar) botonGuardar.style.display = esReposicion ? 'none' : 'block';
    if (botonReponer) botonReponer.style.display = esReposicion ? 'block' : 'none';
    actualizarEtiquetaStockProducto();
}

/** Restablece el formulario de producto a su estado inicial (modo nuevo, valores por defecto y campos habilitados). */
function restablecerFormularioProducto() {
    const form = document.getElementById('nuevoProductoForm');
    if (form) form.reset();
    const stockMinimo = document.getElementById('stockMinimo');
    const upm = document.getElementById('unidadesPorMedida');
    const upb = document.getElementById('unidadesPorBulto');
    if (stockMinimo) stockMinimo.value = '5';
    if (upm) upm.value = '1';
    if (upb) upb.value = '1';
    ocultarSugerenciasNuevoProducto('codigoProductoSuggestions');
    ocultarSugerenciasNuevoProducto('nombreProductoSuggestions');
    establecerModoFormularioProducto('nuevo');
    manejarCambioUnidad();
}

/** Carga los datos de un producto activo en el formulario y activa el modo Reponer Stock. */
function cargarProductoEnFormularioReposicion(p, conservarDescripcion = false) {
    if (!p) return;
    const campoCodigo = document.getElementById('codigoProducto');
    const yaEraMismoProducto =
        modoFormularioProducto === 'reposicion' &&
        normalizarTexto(campoCodigo?.value || '').trim() === normalizarTexto(p.codigo || '').trim();

    campoCodigo.value = p.codigo || '';
    document.getElementById('nombreProducto').value = p.nombre || '';
    document.getElementById('categoriaProducto').value = p.categoria || '';
    document.getElementById('unidadProducto').value = p.unidad || '';
    document.getElementById('unidadesPorMedida').value = p.unidadesPorMedida || 1;
    document.getElementById('stockMinimo').value = p.stockMinimo;
    if (!conservarDescripcion) {
        document.getElementById('descripcionProducto').value = `Reposición de stock para ${p.nombre}`;
    }
    if (!yaEraMismoProducto) {
        const stockInicial = document.getElementById('stockInicial');
        if (stockInicial) stockInicial.value = '0';
    }
    if (p.unidad === 'BULTO') document.getElementById('unidadesPorBulto').value = p.unidadesPorBulto || 1;
    else document.getElementById('unidadesPorBulto').value = '1';
    manejarCambioUnidad();
    establecerModoFormularioProducto('reposicion');
}

/** Si el código escrito pertenece a un producto activo, carga sus datos y activa el modo Reponer Stock. */
function verificarCodigoExistente() {
    const campoCodigo = document.getElementById('codigoProducto');
    if (!campoCodigo) return;
    const cod = campoCodigo.value.trim();

    if (!cod) {
        establecerModoFormularioProducto('nuevo');
        return;
    }

    const codigoBuscado = normalizarTexto(cod).trim();
    const pe = buscarProductoPorCodigo(cod);
    if (!pe) {
        establecerModoFormularioProducto('nuevo');
        return;
    }

    if (!esProductoActivo(pe)) {
        mostrarMensaje(
            `El código "${cod}" pertenece a un producto desactivado. Reactívelo desde Inventario (filtro "Solo desactivados").`,
            'warning'
        );
        establecerModoFormularioProducto('nuevo');
        return;
    }

    const yaCargadoEnReposicion =
        modoFormularioProducto === 'reposicion' &&
        normalizarTexto(campoCodigo.value).trim() === normalizarTexto(pe.codigo || '').trim();
    cargarProductoEnFormularioReposicion(pe, yaCargadoEnReposicion);
}

/** Registra un producto nuevo y su movimiento de entrada inicial en una sola transacción. */
async function guardarProducto(e) {
    e.preventDefault();
    // En modo reposición, Enter en el formulario debe reponer stock y no intentar crear un producto.
    if (modoFormularioProducto === 'reposicion') {
        await guardarReposicion();
        return;
    }
    const cod = document.getElementById('codigoProducto').value.trim();
    const nom = document.getElementById('nombreProducto').value.trim();
    const cat = document.getElementById('categoriaProducto').value;
    const und = document.getElementById('unidadProducto').value;
    const si = parseFloat(document.getElementById('stockInicial').value);
    const sm = parseInt(document.getElementById('stockMinimo').value);
    const desc = document.getElementById('descripcionProducto').value.trim();
    let upm = 1,
        upb = null;
    if (und === 'BULTO') {
        upb = parseInt(document.getElementById('unidadesPorBulto').value);
        if (isNaN(upb) || upb <= 0) {
            mostrarMensaje('Unidades por bulto >0', 'error');
            return;
        }
    } else {
        upm = parseInt(document.getElementById('unidadesPorMedida').value);
        if (isNaN(upm) || upm <= 0) {
            mostrarMensaje('Unidades por medida >0', 'error');
            return;
        }
    }
    if (!cod || !nom || !cat || !und || isNaN(si) || si < 0 || isNaN(sm)) {
        mostrarMensaje('Complete todos los campos', 'error');
        return;
    }
    if (sm < 1) {
        mostrarMensaje('El stock mínimo debe ser mayor a 0', 'error');
        return;
    }
    const codigoNormalizado = normalizarTexto(cod).trim();
    const existente = buscarProductoPorCodigo(cod);
    if (existente) {
        mostrarMensaje(
            esProductoActivo(existente)
                ? 'Código ya existe. Use reposición.'
                : 'El código pertenece a un producto desactivado. Reactívelo desde Inventario.',
            'error'
        );
        return;
    }

    const { runTransaction, doc, collection } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const productoRef = doc(collection(db, 'productos'));
    const movimientoRef = doc(collection(db, 'movimientos'));
    const contadorProductoRef = doc(db, 'contadores', 'productos');
    const contadorMovimientoRef = doc(db, 'contadores', 'movimientos');
    const boton = document.getElementById('saveProductBtn');
    if (boton) boton.disabled = true;

    try {
        await runTransaction(db, async (transaction) => {
            const contadorProductoSnap = await transaction.get(contadorProductoRef);
            const contadorMovimientoSnap = await transaction.get(contadorMovimientoRef);
            const nuevoProductoId = calcularSiguienteId(contadorProductoSnap, maxProductoIdLocal());
            const nuevoMovimientoId = calcularSiguienteId(contadorMovimientoSnap, maxMovimientoIdLocal());
            const ahora = new Date().toISOString();
            const fechaHora = formatearFechaHora();
            const nuevoProducto = {
                id: nuevoProductoId,
                codigo: cod,
                nombre: nom,
                categoria: cat,
                stock: redondearNumero(si, PRECISION_DECIMALES_STOCK),
                stockMinimo: redondearNumero(sm, PRECISION_DECIMALES_STOCK),
                unidad: und,
                descripcion: desc,
                fechaRegistro: fechaHora.split(' ')[0],
                createdAt: ahora,
                updatedAt: ahora,
                unidadesPorMedida: upm,
                activo: true
            };
            if (und === 'BULTO') nuevoProducto.unidadesPorBulto = upb;
            const utInicial = calcularUnidadesTotales(nuevoProducto);
            const movimientoInicial = {
                id: nuevoMovimientoId,
                fechaHora: fechaHora,
                tipo: 'entrada',
                productoId: nuevoProductoId,
                producto: nom,
                cantidad: utInicial,
                stockAntes: 0,
                stockDespues: utInicial,
                departamento: 'Almacén',
                usuario: 'N/A',
                observaciones: 'Registro inicial: ' + (desc || 'Sin observaciones'),
                responsable: 'Admin Sistema',
                createdAt: ahora
            };

            transaction.set(contadorProductoRef, { valor: nuevoProductoId }, { merge: true });
            transaction.set(contadorMovimientoRef, { valor: nuevoMovimientoId }, { merge: true });
            transaction.set(productoRef, nuevoProducto);
            transaction.set(movimientoRef, movimientoInicial);
        });

        mostrarMensaje('Producto registrado', 'success');
        restablecerFormularioProducto();
    } catch (error) {
        console.error('Error al guardar producto:', error);
        mostrarMensaje(error.message || 'Error al guardar', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

/** Abre el modal de edición con el formulario generado a partir de los datos del producto seleccionado. */
function editarProducto(id) {
    const p = buscarProductoPorId(id);
    if (!p) return;
    currentEditId = obtenerIdentificadorProducto(p);

    const mb = document.querySelector('#editModal .modal-body');
    if (!mb) return;

    const ut = calcularUnidadesTotales(p);
    // Se conservan hasta 6 decimales para no redondear el stock al abrir y guardar sin cambios.
    const sm = redondearNumero(parseFloat(p.stock) || 0, PRECISION_DECIMALES_STOCK);

    const unidadesHtml =
        p.unidad === 'BULTO'
            ? `
            <div class="form-row" id="editBultoRow">
                <div class="form-group">
                    <label>Unidades por Bulto *</label>
                    <input type="number" id="editUnidadesPorBulto" min="1" step="1" value="${escapeHtml(p.unidadesPorBulto || 1)}" required>
                    <small>Ej: 48 unidades por bulto</small>
                </div>
            </div>`
            : `
            <div class="form-row" id="editUnidadesPorMedidaRow">
                <div class="form-group">
                    <label>Unidades por Medida *</label>
                    <input type="number" id="editUnidadesPorMedida" min="1" step="1" value="${escapeHtml(p.unidadesPorMedida || 1)}" required>
                    <small>Ej: 24 unidades por caja</small>
                </div>
            </div>`;

    mb.innerHTML = `
        <form id="editForm">
            <div class="form-row">
                <div class="form-group">
                    <label>Código *</label>
                    <input type="text" id="editCodigo" value="${escapeHtml(p.codigo)}" required>
                </div>
                <div class="form-group">
                    <label>Nombre *</label>
                    <input type="text" id="editNombre" value="${escapeHtml(p.nombre)}" required>
                </div>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label>Categoría *</label>
                    <select id="editCategoria" required>
                        ${crearOpcionesHtmlCatalogo(obtenerOpcionesCategorias(), p.categoria)}
                    </select>
                </div>
                <div class="form-group">
                    <label>Unidad *</label>
                    <select id="editUnidad" required>
                        ${crearOpcionesHtmlCatalogo(obtenerOpcionesUnidades(), p.unidad)}
                    </select>
                </div>
            </div>
            ${unidadesHtml}
            <div class="form-row">
                <div class="form-group">
                    <label id="editStockLabel">Stock (en ${escapeHtml(p.unidad)}) *</label>
                    <input type="number" id="editStock" value="${sm}" min="0" step="any" required>
                    <small id="editStockUnidades">Equivale a ${ut.toFixed(2)} unidades totales</small>
                </div>
                <div class="form-group">
                    <label id="editStockMinimoLabel">Stock Mínimo (en ${escapeHtml(p.unidad)}) *</label>
                    <input type="number" id="editStockMinimo" value="${escapeHtml(p.stockMinimo)}" min="1" step="1" required>
                </div>
            </div>
            <div class="form-row">
                <div class="form-group full-width">
                    <label>Descripción</label>
                    <textarea id="editDescripcion" rows="2">${escapeHtml(p.descripcion || '')}</textarea>
                </div>
            </div>
            <div class="form-buttons">
                <button type="submit" class="btn btn-primary">Guardar Cambios</button>
                <button type="button" id="cancelEdit" class="btn btn-secondary">Cancelar</button>
            </div>
        </form>`;

    abrirModal('editModal', '#editCodigo');

    // Unidad y factores que corresponden a los valores mostrados actualmente en el formulario.
    const estadoEdicion = {
        unidad: p.unidad,
        unidadesPorMedida: Number(p.unidadesPorMedida) || 1,
        unidadesPorBulto: Number(p.unidadesPorBulto) || 1
    };

    const leerFactoresFormulario = () => {
        const unidad = document.getElementById('editUnidad')?.value || estadoEdicion.unidad;
        const factorBulto = parseInt(document.getElementById('editUnidadesPorBulto')?.value, 10);
        const factorMedida = parseInt(document.getElementById('editUnidadesPorMedida')?.value, 10);
        return {
            unidad,
            unidadesPorMedida: !isNaN(factorMedida) && factorMedida > 0 ? factorMedida : 1,
            unidadesPorBulto: !isNaN(factorBulto) && factorBulto > 0 ? factorBulto : 1
        };
    };

    /** Actualiza las etiquetas de unidad y la vista previa de unidades totales del modal. */
    const actualizarVistaEdicion = () => {
        const unidad = document.getElementById('editUnidad')?.value || '';
        const etiquetaStock = document.getElementById('editStockLabel');
        const etiquetaMinimo = document.getElementById('editStockMinimoLabel');
        const vistaStock = document.getElementById('editStockUnidades');
        if (etiquetaStock) etiquetaStock.textContent = `Stock (en ${unidad}) *`;
        if (etiquetaMinimo) etiquetaMinimo.textContent = `Stock Mínimo (en ${unidad}) *`;
        if (!vistaStock) return;

        const factores = leerFactoresFormulario();
        const stock = parseFloat(document.getElementById('editStock')?.value) || 0;
        const minimo = parseFloat(document.getElementById('editStockMinimo')?.value) || 0;
        const totales = calcularUnidadesTotales({ ...factores, stock });
        const totalesMinimo = calcularUnidadesTotales({ ...factores, stock: minimo });
        vistaStock.textContent = `Equivale a ${totales.toFixed(2)} unidades totales (mínimo: ${totalesMinimo.toFixed(2)} und)`;
    };

    /** Convierte stock y stock mínimo al nuevo formato para conservar las mismas unidades totales. */
    const convertirValoresEdicion = () => {
        const stockInput = document.getElementById('editStock');
        const minimoInput = document.getElementById('editStockMinimo');
        if (!stockInput || !minimoInput) return;

        const stockActual = parseFloat(stockInput.value);
        const minimoActual = parseInt(minimoInput.value, 10);
        const totalesStock = calcularUnidadesTotales({
            ...estadoEdicion,
            stock: isNaN(stockActual) ? 0 : stockActual
        });
        const totalesMinimo = calcularUnidadesTotales({
            ...estadoEdicion,
            stock: isNaN(minimoActual) ? 0 : minimoActual
        });
        const factoresNuevos = leerFactoresFormulario();

        stockInput.value = redondearNumero(calcularStockDesdeUnidades(factoresNuevos, totalesStock), PRECISION_DECIMALES_STOCK);
        minimoInput.value = Math.max(1, Math.ceil(calcularStockDesdeUnidades(factoresNuevos, totalesMinimo)));
        Object.assign(estadoEdicion, factoresNuevos);
        actualizarVistaEdicion();
    };

    const vincularFactoresEdicion = () => {
        document
            .querySelectorAll('#editForm #editUnidadesPorBulto, #editForm #editUnidadesPorMedida')
            .forEach((input) => {
                input.onchange = convertirValoresEdicion;
            });
    };

    const crearFilaFactorEdicion = (unidad, valorInicial = 1) => {
        const esBulto = unidad === 'BULTO';
        const valor = Math.max(1, parseInt(valorInicial, 10) || 1);
        const fila = document.createElement('div');
        fila.className = 'form-row';
        fila.id = esBulto ? 'editBultoRow' : 'editUnidadesPorMedidaRow';
        fila.innerHTML = esBulto
            ? `<div class="form-group">
                    <label>Unidades por Bulto *</label>
                    <input type="number" id="editUnidadesPorBulto" min="1" step="1" value="${valor}" required>
                    <small>Ej: 48 unidades por bulto</small>
                </div>`
            : `<div class="form-group">
                    <label>Unidades por Medida *</label>
                    <input type="number" id="editUnidadesPorMedida" min="1" step="1" value="${valor}" required>
                    <small>Ej: 24 unidades por caja</small>
                </div>`;
        return fila;
    };

    const selectUnidad = document.getElementById('editUnidad');
    if (selectUnidad) {
        selectUnidad.onchange = function () {
            const unidadSeleccionada = this.value;
            const filaBulto = document.getElementById('editBultoRow');
            const filaMedida = document.getElementById('editUnidadesPorMedidaRow');
            const factorAnterior =
                estadoEdicion.unidad === 'BULTO' ? estadoEdicion.unidadesPorBulto : estadoEdicion.unidadesPorMedida;
            if (unidadSeleccionada === 'BULTO') {
                if (filaMedida) filaMedida.remove();
                if (!filaBulto) {
                    const filaReferencia = document.querySelector('#editForm .form-row:nth-child(2)');
                    if (filaReferencia) filaReferencia.after(crearFilaFactorEdicion('BULTO', factorAnterior));
                }
            } else {
                if (filaBulto) filaBulto.remove();
                if (!filaMedida) {
                    const filaReferencia = document.querySelector('#editForm .form-row:nth-child(2)');
                    if (filaReferencia) filaReferencia.after(crearFilaFactorEdicion(unidadSeleccionada, factorAnterior));
                }
            }
            vincularFactoresEdicion();
            convertirValoresEdicion();
        };
    }

    vincularFactoresEdicion();
    document.getElementById('editStock').oninput = actualizarVistaEdicion;
    document.getElementById('editStockMinimo').oninput = actualizarVistaEdicion;
    document.getElementById('editForm').onsubmit = (e) => {
        e.preventDefault();
        // Garantiza que un cambio de factor pendiente (sin blur) se convierta antes de guardar.
        convertirValoresEdicion();
        guardarCambiosEdicion();
    };
    document.getElementById('cancelEdit').onclick = cerrarModal;
    actualizarVistaEdicion();
}

/**
 * Guarda los cambios del producto editado. Si cambia el stock (o la unidad/factor que lo define),
 * aplica el cambio dentro de una transacción y registra un movimiento de ajuste para conservar el historial.
 */
async function guardarCambiosEdicion() {
    const p = buscarProductoPorId(currentEditId);
    if (!p) return;
    const cod = document.getElementById('editCodigo')?.value.trim();
    const nom = document.getElementById('editNombre')?.value.trim();
    const cat = document.getElementById('editCategoria')?.value;
    const und = document.getElementById('editUnidad')?.value;
    const stk = parseFloat(document.getElementById('editStock')?.value);
    const stkm = parseInt(document.getElementById('editStockMinimo')?.value, 10);
    const desc = document.getElementById('editDescripcion')?.value.trim();
    let upm, upb;
    if (!cod || !nom || !cat || !und || isNaN(stk) || isNaN(stkm)) {
        mostrarMensaje('Complete todos los campos', 'error');
        return;
    }
    if (stk < 0) {
        mostrarMensaje('El stock no puede ser negativo', 'error');
        return;
    }
    if (stkm < 1) {
        mostrarMensaje('El stock mínimo debe ser mayor a 0', 'error');
        return;
    }
    const codigoNormalizado = normalizarTexto(cod).trim();
    if (productos.some((px) => px !== p && normalizarTexto(px.codigo || '').trim() === codigoNormalizado)) {
        mostrarMensaje('El código ya existe', 'error');
        return;
    }
    if (und === 'BULTO') {
        const upbi = document.getElementById('editUnidadesPorBulto');
        if (!upbi) {
            mostrarMensaje('Complete unidades por bulto', 'error');
            return;
        }
        upb = parseInt(upbi.value, 10);
        if (isNaN(upb) || upb <= 0) {
            mostrarMensaje('Unidades por bulto debe ser >0', 'error');
            return;
        }
        upm = 1;
    } else {
        const upmi = document.getElementById('editUnidadesPorMedida');
        if (!upmi) {
            mostrarMensaje('Complete unidades por medida', 'error');
            return;
        }
        upm = parseInt(upmi.value, 10);
        if (isNaN(upm) || upm <= 0) {
            mostrarMensaje('Unidades por medida debe ser >0', 'error');
            return;
        }
        upb = null;
    }

    const ahora = new Date().toISOString();
    const up = {
        codigo: cod,
        nombre: nom,
        categoria: cat,
        stockMinimo: redondearNumero(stkm, PRECISION_DECIMALES_STOCK),
        descripcion: desc,
        updatedAt: ahora
    };
    const stockRedondeado = redondearNumero(stk, PRECISION_DECIMALES_STOCK);
    const stockActualLocal = parseFloat(p.stock) || 0;
    const cambiaUnidadOFactor =
        und !== p.unidad ||
        (Number(p.unidadesPorMedida) || 1) !== upm ||
        (und === 'BULTO' && (Number(p.unidadesPorBulto) || 1) !== upb);
    const tocaStock = cambiaUnidadOFactor || Math.abs(stockRedondeado - stockActualLocal) > 0.0001;

    if (tocaStock) {
        up.stock = stockRedondeado;
        up.unidad = und;
        up.unidadesPorMedida = upm;
        if (und === 'BULTO') up.unidadesPorBulto = upb;
        else if (p.unidadesPorBulto) up.unidadesPorBulto = null;
    }

    const boton = document.querySelector('#editForm button[type="submit"]');
    if (boton) boton.disabled = true;
    try {
        if (!tocaStock) {
            const ok = await updateProductInFirebase(p.firebaseId, up);
            if (!ok) return;
            mostrarMensaje('Producto actualizado', 'success');
            cerrarModal();
            return;
        }

        const { runTransaction, doc, collection } = window.firebaseFunctions;
        const db = window.firebaseDB;
        const productoRef = doc(db, 'productos', p.firebaseId);
        const contadorRef = doc(db, 'contadores', 'movimientos');
        const movimientoRef = doc(collection(db, 'movimientos'));

        await runTransaction(db, async (transaction) => {
            const productoSnap = await transaction.get(productoRef);
            const contadorSnap = await transaction.get(contadorRef);
            if (!productoSnap.exists()) throw new Error('El producto ya no existe');

            const productoActual = normalizarProducto(productoSnap.data(), p.firebaseId);
            const unidadesActuales = calcularUnidadesTotales(productoActual);
            const unidadesNuevas = calcularUnidadesTotales({ ...productoActual, ...up });
            const diferencia = redondearNumero(unidadesNuevas - unidadesActuales, PRECISION_DECIMALES_STOCK);

            transaction.update(productoRef, up);

            if (Math.abs(diferencia) > 0.001) {
                const nuevoMovId = calcularSiguienteId(contadorSnap, maxMovimientoIdLocal());
                transaction.set(contadorRef, { valor: nuevoMovId }, { merge: true });
                transaction.set(movimientoRef, {
                    id: nuevoMovId,
                    fechaHora: formatearFechaHora(),
                    tipo: 'ajuste',
                    direccion: diferencia > 0 ? 'entrada' : 'salida',
                    productoId: obtenerIdProductoParaMovimiento(productoActual),
                    producto: nom,
                    cantidad: redondearNumero(Math.abs(diferencia), PRECISION_DECIMALES_STOCK),
                    stockAntes: unidadesActuales,
                    stockDespues: unidadesNuevas,
                    departamento: 'Almacén',
                    usuario: 'N/A',
                    observaciones: `Ajuste por edición de producto: ${formatearStockMostrado(productoActual)} ${productoActual.unidad} a ${formatearStockMostrado({ stock: stockRedondeado })} ${und}`,
                    responsable: 'Admin Sistema',
                    createdAt: ahora
                });
            }
        });

        mostrarMensaje('Producto actualizado', 'success');
        cerrarModal();
    } catch (e) {
        console.error('Error al actualizar producto:', e);
        mostrarMensaje(e.message || 'Error al actualizar', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

/** Abre el formulario de producto en modo reposición para un producto activo. */
function irAReposicion(pid) {
    const p = buscarProductoPorId(pid);
    if (!p || !esProductoActivo(p)) {
        mostrarMensaje('Producto no disponible o desactivado', 'warning');
        return;
    }
    mostrarSeccion('nuevo-producto');
    cargarProductoEnFormularioReposicion(p);
}

/** Suma stock a un producto activo y registra el movimiento de reposición en una transacción. */
async function guardarReposicion() {
    const cod = document.getElementById('codigoProducto').value.trim();
    const cant = parseFloat(document.getElementById('stockInicial').value);
    const mot = document.getElementById('descripcionProducto').value.trim();
    if (!cod || isNaN(cant) || cant <= 0) {
        mostrarMensaje('Complete los campos', 'error');
        return;
    }
    const codigoNormalizado = normalizarTexto(cod).trim();
    const p = buscarProductoPorCodigo(cod);
    if (!p) {
        mostrarMensaje('Producto no encontrado', 'error');
        return;
    }
    if (!esProductoActivo(p)) {
        mostrarMensaje('El producto está desactivado. Reactívelo para reponer stock.', 'error');
        return;
    }

    const { runTransaction, doc, collection } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const productoRef = doc(db, 'productos', p.firebaseId);
    const contadorRef = doc(db, 'contadores', 'movimientos');
    const movimientoRef = doc(collection(db, 'movimientos'));
    const boton = document.getElementById('repositionBtn');
    if (boton) boton.disabled = true;

    try {
        let mensajeExito = '';
        await runTransaction(db, async (transaction) => {
            const productoSnap = await transaction.get(productoRef);
            const contadorSnap = await transaction.get(contadorRef);
            if (!productoSnap.exists()) throw new Error('El producto ya no existe');
            const producto = normalizarProducto(productoSnap.data(), p.firebaseId);
            if (!esProductoActivo(producto)) throw new Error('El producto está desactivado');

            const stockActual = parseFloat(producto.stock) || 0;
            const nuevoStock = redondearNumero(stockActual + cant, PRECISION_DECIMALES_STOCK);
            const unidadesAntes = calcularUnidadesTotales(producto);
            const unidadesDespues = calcularUnidadesTotales({ ...producto, stock: nuevoStock });
            const unidadesAgregadas = redondearNumero(
                unidadesDespues - unidadesAntes,
                PRECISION_DECIMALES_STOCK
            );
            const nuevoMovId = calcularSiguienteId(contadorSnap, maxMovimientoIdLocal());
            const ahora = new Date().toISOString();
            const movimiento = {
                id: nuevoMovId,
                fechaHora: formatearFechaHora(),
                tipo: 'reposicion',
                productoId: obtenerIdProductoParaMovimiento(producto),
                producto: producto.nombre,
                cantidad: unidadesAgregadas,
                stockAntes: unidadesAntes,
                stockDespues: unidadesDespues,
                departamento: 'Almacén',
                usuario: 'N/A',
                observaciones: mot || `Reposición de ${cant} ${producto.unidad}`,
                responsable: 'Admin Sistema',
                createdAt: ahora
            };

            transaction.set(contadorRef, { valor: nuevoMovId }, { merge: true });
            transaction.update(productoRef, { stock: nuevoStock, updatedAt: ahora });
            transaction.set(movimientoRef, movimiento);
            mensajeExito = `Reposición exitosa. +${unidadesAgregadas.toFixed(2)} unidades`;
        });

        mostrarMensaje(mensajeExito, 'success');
        restablecerFormularioProducto();
    } catch (error) {
        console.error('Error en reposición:', error);
        mostrarMensaje(error.message || 'Error en reposición', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

/** Abre el modal de confirmación para desactivar un producto. */
function confirmarDesactivacion(id) {
    currentEditId = id;
    abrirModal('confirmModal', '#cancelDelete');
}

/** Desactiva lógicamente el producto (activo = false) conservando todo su historial. */
async function desactivarProducto() {
    const p = buscarProductoPorId(currentEditId);
    if (!p) return;
    if (!esProductoActivo(p)) {
        mostrarMensaje('El producto ya está desactivado', 'warning');
        cerrarModal();
        return;
    }
    const ahora = new Date().toISOString();
    const ok = await updateProductInFirebase(p.firebaseId, { activo: false, desactivadoAt: ahora, updatedAt: ahora });
    if (!ok) return;
    mostrarMensaje('Producto desactivado. Su historial se conserva.', 'success');
    cerrarModal();
}

/** Reactiva un producto desactivado para que vuelva a estar disponible en el sistema. */
async function reactivarProducto(id) {
    const p = buscarProductoPorId(id);
    if (!p) return;
    const ahora = new Date().toISOString();
    const ok = await updateProductInFirebase(p.firebaseId, { activo: true, reactivadoAt: ahora, updatedAt: ahora });
    if (ok) mostrarMensaje('Producto reactivado', 'success');
}

// ============================================================================
// 9. ASIGNACIONES Y SOLICITUDES
// ============================================================================

/** Muestra en el formulario de asignación el stock disponible y el aviso de stock fraccionado del producto. */
function actualizarStockDisponibleAsignacion(p) {
    const stockDisponible = document.getElementById('stockDisponible');
    const advertencia = document.getElementById('decimalStockWarning');
    if (!p) {
        if (stockDisponible) stockDisponible.value = '';
        if (advertencia) advertencia.style.display = 'none';
        return;
    }
    const unidadesTotales = calcularUnidadesTotales(p);
    if (stockDisponible) stockDisponible.value = obtenerEquivalencia(p, unidadesTotales);
    if (advertencia) {
        const stockValue = parseFloat(p.stock) || 0;
        advertencia.style.display = Math.abs(stockValue % 1) > 0.001 ? 'block' : 'none';
    }
}

/** Limpia el producto seleccionado (campo oculto) y los indicadores de stock del formulario de asignación. */
function limpiarSeleccionProductoAsignacion() {
    const hidden = document.getElementById('productoAsignar');
    if (hidden) hidden.value = '';
    actualizarStockDisponibleAsignacion(null);
    const equivalencia = document.getElementById('equivalenciaUnidades');
    const nuevoStock = document.getElementById('nuevoStockUnidades');
    if (equivalencia) equivalencia.textContent = '0 unidades';
    if (nuevoStock) nuevoStock.textContent = '0 unidades';
}

/** Abre la sección de asignación con el producto activo preseleccionado y enfoca la cantidad. */
function irAAsignacion(pid) {
    const p = buscarProductoPorId(pid);
    if (!p || !esProductoActivo(p)) {
        mostrarMensaje('Producto no disponible o desactivado', 'warning');
        return;
    }
    mostrarSeccion('asignacion');
    const hidden = document.getElementById('productoAsignar');
    const input = document.getElementById('productoAsignarInput');
    const sugerencias = document.getElementById('productoAsignarSuggestions');
    if (sugerencias) sugerencias.style.display = 'none';
    if (hidden) hidden.value = obtenerIdentificadorProducto(p);
    if (input) input.value = p.nombre;

    actualizarStockDisponibleAsignacion(p);
    const cantidadInput = document.getElementById('cantidadAsignarUnidades');
    if (cantidadInput) cantidadInput.value = 0;
    calcularEquivalenciaAsignacion();
    if (cantidadInput) {
        cantidadInput.focus();
        cantidadInput.select?.();
    }
}

/** Actualiza la equivalencia en unidades y el stock resultante según la cantidad a asignar. */
function calcularEquivalenciaAsignacion() {
    const pid = document.getElementById('productoAsignar').value;
    const ci = document.getElementById('cantidadAsignarUnidades');
    if (!pid || !ci) return;
    const p = buscarProductoPorId(pid);
    if (!p) return;
    const cant = parseFloat(ci.value) || 0;
    const uta = calcularUnidadesTotales(p);
    document.getElementById('equivalenciaUnidades').textContent = obtenerEquivalencia(p, cant);
    if (cant > 0) {
        document.getElementById('nuevoStockUnidades').textContent = obtenerEquivalencia(p, uta - cant);
    } else {
        document.getElementById('nuevoStockUnidades').textContent = obtenerEquivalencia(p, uta);
    }
}

/**
 * Mantiene al día la selección de asignación: limpia el producto si ya no existe o fue desactivado
 * y actualiza el stock disponible y la equivalencia si el stock cambió en tiempo real.
 */
function cargarProductosAsignacion() {
    const input = document.getElementById('productoAsignarInput');
    const hidden = document.getElementById('productoAsignar');
    if (!input || !hidden || !hidden.value) return;

    const p = buscarProductoPorId(hidden.value);
    if (!p || !esProductoActivo(p)) {
        input.value = '';
        limpiarSeleccionProductoAsignacion();
        return;
    }
    actualizarStockDisponibleAsignacion(p);
    calcularEquivalenciaAsignacion();
}

/** Registra una salida por asignación, validando y descontando stock en una sola transacción. */
async function registrarAsignacion(e) {
    e.preventDefault();
    const pid = document.getElementById('productoAsignar').value;
    const cant = parseFloat(document.getElementById('cantidadAsignarUnidades').value);
    const depto = document.getElementById('departamentoAsignar').value;
    const usu = document.getElementById('usuarioAsignar').value.trim();
    const fh = document.getElementById('fechaAsignacion').value;
    const obs = document.getElementById('observacionesAsignacion').value.trim();
    if (!pid || isNaN(cant) || cant <= 0 || !depto || !usu || !fh) {
        mostrarMensaje('Complete todos los campos', 'error');
        return;
    }
    const p = buscarProductoPorId(pid);
    if (!p) {
        mostrarMensaje('Producto no encontrado', 'error');
        return;
    }
    if (!esProductoActivo(p)) {
        mostrarMensaje('El producto está desactivado', 'error');
        return;
    }

    const { runTransaction, doc, collection } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const productoRef = doc(db, 'productos', p.firebaseId);
    const contadorRef = doc(db, 'contadores', 'movimientos');
    const movimientoRef = doc(collection(db, 'movimientos'));
    const boton = e.submitter || document.querySelector('#asignacionForm button[type="submit"]');
    if (boton) boton.disabled = true;

    try {
        let mensajeExito = '';
        await runTransaction(db, async (transaction) => {
            const productoSnap = await transaction.get(productoRef);
            const contadorSnap = await transaction.get(contadorRef);
            if (!productoSnap.exists()) throw new Error('El producto ya no existe');
            const producto = normalizarProducto(productoSnap.data(), p.firebaseId);
            if (!esProductoActivo(producto)) throw new Error('El producto está desactivado');

            const uta = calcularUnidadesTotales(producto);
            const cantidadAsignada = redondearNumero(cant, PRECISION_DECIMALES_STOCK);
            if (cantidadAsignada > uta + 0.001) throw new Error(`Stock insuficiente: ${uta.toFixed(2)} unidades`);
            const nut = redondearNumero(uta - cantidadAsignada, PRECISION_DECIMALES_STOCK);
            const ns = calcularStockDesdeUnidades(producto, nut);
            const nuevoMovId = calcularSiguienteId(contadorSnap, maxMovimientoIdLocal());
            const ahora = new Date().toISOString();
            const movimiento = {
                id: nuevoMovId,
                fechaHora: formatearFechaHora(fh),
                tipo: 'salida',
                productoId: obtenerIdProductoParaMovimiento(producto),
                producto: producto.nombre,
                cantidad: cantidadAsignada,
                stockAntes: uta,
                stockDespues: nut,
                departamento: depto,
                usuario: usu,
                observaciones: obs || 'Asignación de material',
                responsable: 'Admin Sistema',
                createdAt: ahora
            };

            transaction.set(contadorRef, { valor: nuevoMovId }, { merge: true });
            transaction.update(productoRef, { stock: ns, updatedAt: ahora });
            transaction.set(movimientoRef, movimiento);
            mensajeExito = `Asignación exitosa. Se descontaron ${obtenerEquivalencia(producto, cantidadAsignada)}`;
        });

        mostrarMensaje(mensajeExito, 'success');
        document.getElementById('asignacionForm').reset();
        limpiarSeleccionProductoAsignacion();
        establecerFechaAsignacionActual();
        actualizarSolicitudes();
    } catch (error) {
        console.error('Error en asignación:', error);
        mostrarMensaje(error.message || 'Error en asignación', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

/** Lee los filtros activos de la sección de solicitudes (departamento, mes, año y producto). */
function obtenerFiltrosSolicitudes() {
    return {
        depto: document.getElementById('solicitudesDeptoFilter')?.value || '',
        mes: document.getElementById('solicitudesMesFilter')?.value || '',
        anio: document.getElementById('solicitudesAnioFilter')?.value || '',
        producto: document.getElementById('solicitudesProductoFilter')?.value || ''
    };
}

/** Devuelve las salidas filtradas por departamento, producto, mes y año según los filtros indicados. */
function filtrarSolicitudes({ depto = '', mes = '', anio = '', producto = '' } = {}) {
    let solicitudes = movimientos.filter((m) => m.tipo === 'salida');

    if (depto) solicitudes = solicitudes.filter((s) => s.departamento === depto);
    if (producto) solicitudes = solicitudes.filter((s) => movimientoCoincideProducto(s, producto));
    if (mes || anio) {
        solicitudes = solicitudes.filter((s) => {
            if (!s.fechaHora) return false;
            const fecha = parseFechaLocal(s.fechaHora);
            const mesFecha = String(fecha.getMonth() + 1).padStart(2, '0');
            const anioFecha = fecha.getFullYear();
            if (mes && mesFecha !== mes) return false;
            if (anio && anioFecha.toString() !== anio) return false;
            return true;
        });
    }

    return solicitudes;
}

/**
 * Obtiene el stock antes y después de un movimiento a partir del historial cronológico del producto.
 * Así los valores siempre reflejan el estado real aunque se hayan editado o eliminado movimientos.
 * @returns {{antes: number, despues: number}}
 */
function obtenerStockMovimiento(movimiento) {
    const historial = calcularHistorialStock();
    return historial.get(obtenerIdentificadorMovimiento(movimiento)) || { antes: 0, despues: 0 };
}

/** Rellena los selectores de departamento, mes y año del módulo de solicitudes. */
function cargarFiltrosSolicitudes() {
    const deptoSelect = document.getElementById('solicitudesDeptoFilter');
    const mesSelect = document.getElementById('solicitudesMesFilter');
    const anioSelect = document.getElementById('solicitudesAnioFilter');
    if (!deptoSelect) return;

    // Conserva los filtros elegidos por el usuario al reconstruir las opciones.
    const seleccionPrevia = {
        depto: deptoSelect.value,
        mes: mesSelect?.value || '',
        anio: anioSelect?.value || ''
    };

    renderizarCatalogoSelect('solicitudesDeptoFilter', obtenerOpcionesDepartamentos(), 'Todos los departamentos');

    mesSelect.innerHTML = '<option value="">Todos los meses</option>';
    MESES.forEach((mes, indice) => {
        const mesNumero = String(indice + 1).padStart(2, '0');
        mesSelect.appendChild(crearOpcionSelect(mesNumero, mes));
    });

    anioSelect.innerHTML = '<option value="">Todos los años</option>';
    const anios = new Set();
    movimientos.forEach((m) => {
        if (m.fechaHora) {
            const anio = parseFechaLocal(m.fechaHora).getFullYear();
            anios.add(anio);
        }
    });
    const anioActual = new Date().getFullYear();
    if (anios.size === 0) anios.add(anioActual);
    Array.from(anios)
        .sort((a, b) => b - a)
        .forEach((anio) => {
            anioSelect.appendChild(crearOpcionSelect(anio, anio));
        });

    restaurarValorSelect(deptoSelect, seleccionPrevia.depto);
    restaurarValorSelect(mesSelect, seleccionPrevia.mes);
    restaurarValorSelect(anioSelect, seleccionPrevia.anio);
}

/** Limpia los filtros de solicitudes y vuelve a cargar la tabla. */
function limpiarFiltrosSolicitudes() {
    document.getElementById('solicitudesDeptoFilter').value = '';
    document.getElementById('solicitudesMesFilter').value = '';
    document.getElementById('solicitudesAnioFilter').value = '';
    document.getElementById('solicitudesProductoFilter').value = '';
    actualizarSolicitudes();
}

/** Filtra y dibuja la tabla de solicitudes de salida junto con sus totales. */
function actualizarSolicitudes() {
    if (!esSeccionVisible('solicitudes')) return;
    const solicitudes = filtrarSolicitudes(obtenerFiltrosSolicitudes());

    ordenarPorFechaDescendente(solicitudes);

    document.getElementById('totalSolicitudesCount').textContent = solicitudes.length;
    const totalUnidades = solicitudes.reduce((sum, s) => sum + (parseFloat(s.cantidad) || 0), 0);
    document.getElementById('totalUnidadesSolicitudes').textContent = totalUnidades.toFixed(2);
    const deptosUnicos = new Set(solicitudes.map((s) => s.departamento).filter((d) => d));
    document.getElementById('totalDeptosSolicitudes').textContent = deptosUnicos.size;

    const tbody = document.getElementById('solicitudesTableBody');
    if (solicitudes.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="10" style="text-align:center;"><i class="fas fa-inbox"></i> No hay solicitudes registradas. Use la pestaña "Asignar Material" para crear solicitudes.</td></tr>';
        return;
    }

    tbody.innerHTML = '';
    solicitudes.forEach((s) => {
        const producto = obtenerProductoDeMovimiento(s);
        const { antes: stockAntes, despues: stockDespues } = obtenerStockMovimiento(s);
        const cantidad = parseFloat(s.cantidad) || 0;
        const nombreProducto = obtenerNombreProductoMovimiento(s);
        const codigoProducto = producto ? producto.codigo || '-' : obtenerCodigoProductoMovimiento(s) || '-';

        const row = tbody.insertRow();
        row.innerHTML = `
            <td>${escapeHtml(s.fechaHora || '-')}</td>
            <td><strong>${escapeHtml(s.departamento || '-')}</strong></td>
            <td>${escapeHtml(s.usuario || '-')}</td>
            <td>${escapeHtml(nombreProducto)}</td>
            <td>${escapeHtml(codigoProducto)}</td>
            <td style="font-weight:bold;color:#3498db;">${cantidad.toFixed(2)}</td>
            <td>${escapeHtml(obtenerEquivalencia(producto, cantidad))}</td>
            <td class="stock-col before">${stockAntes.toFixed(2)} und</td>
            <td class="stock-col after">${stockDespues.toFixed(2)} und</td>
            <td><small>${escapeHtml(s.observaciones || '-')}</small></td>
        `;
    });
}

/** Exporta a Excel las solicitudes de salida filtradas. */
function exportarSolicitudesExcel() {
    const filtros = obtenerFiltrosSolicitudes();
    const { depto: deptoFilter, mes: mesFilter, anio: anioFilter } = filtros;
    const solicitudes = filtrarSolicitudes(filtros);
    solicitudes.sort((a, b) => parseFechaLocal(b.fechaHora) - parseFechaLocal(a.fechaHora));

    if (solicitudes.length === 0) {
        mostrarMensaje('No hay solicitudes para exportar con los filtros seleccionados', 'warning');
        return;
    }

    const data = solicitudes.map((s) => {
        const producto = obtenerProductoDeMovimiento(s);
        const { antes: stockAntes, despues: stockDespues } = obtenerStockMovimiento(s);

        return {
            Fecha: s.fechaHora || '',
            Departamento: s.departamento || '',
            Usuario: s.usuario || '',
            Producto: obtenerNombreProductoMovimiento(s),
            Codigo: producto ? producto.codigo || '' : obtenerCodigoProductoMovimiento(s),
            Cantidad_Solicitada: (parseFloat(s.cantidad) || 0).toFixed(2),
            Stock_Antes_Unidades: stockAntes.toFixed(2),
            Stock_Despues_Unidades: stockDespues.toFixed(2),
            Observaciones: s.observaciones || ''
        };
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Solicitudes por Depto');

    let nombre = `solicitudes-departamento`;
    if (deptoFilter) nombre += `-${deptoFilter}`;
    if (mesFilter) nombre += `-${MESES[parseInt(mesFilter, 10) - 1]}`;
    if (anioFilter) nombre += `-${anioFilter}`;
    nombre += `.xlsx`;

    XLSX.writeFile(wb, nombre);
    mostrarMensaje(`Exportadas ${solicitudes.length} solicitudes a Excel`, 'success');
}

/** Exporta a PDF las solicitudes de salida filtradas. */
function exportarSolicitudesPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');

    const filtros = obtenerFiltrosSolicitudes();
    const { depto: deptoFilter, mes: mesFilter, anio: anioFilter } = filtros;
    const productoFilter = filtros.producto || '';
    const solicitudes = filtrarSolicitudes(filtros);
    solicitudes.sort((a, b) => parseFechaLocal(b.fechaHora) - parseFechaLocal(a.fechaHora));

    if (solicitudes.length === 0) {
        mostrarMensaje('No hay solicitudes para exportar con los filtros seleccionados', 'warning');
        return;
    }

    doc.setFontSize(16);
    doc.text('Reporte de Solicitudes por Departamento', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, 23);

    let filtrosTexto = '';
    if (deptoFilter) filtrosTexto += `Departamento: ${deptoFilter} | `;
    if (mesFilter) filtrosTexto += `Mes: ${MESES[parseInt(mesFilter, 10) - 1]} | `;
    if (anioFilter) filtrosTexto += `Año: ${anioFilter} | `;
    if (productoFilter) filtrosTexto += `Producto: ${productoFilter}`;
    if (!filtrosTexto || filtrosTexto === '') filtrosTexto = 'Todos los registros';
    doc.text(filtrosTexto, 14, 31);

    const totalUnidades = solicitudes.reduce((sum, s) => sum + (parseFloat(s.cantidad) || 0), 0);
    doc.text(`Total Solicitudes: ${solicitudes.length} | Total Unidades: ${totalUnidades.toFixed(2)}`, 14, 39);

    const td = solicitudes.map((s) => {
        const { antes: stockAntes, despues: stockDespues } = obtenerStockMovimiento(s);

        return [
            s.fechaHora || '',
            s.departamento || '',
            s.usuario || '',
            obtenerNombreProductoMovimiento(s),
            (parseFloat(s.cantidad) || 0).toFixed(2),
            stockAntes.toFixed(2),
            stockDespues.toFixed(2)
        ];
    });

    doc.autoTable({
        head: [['Fecha', 'Departamento', 'Usuario', 'Producto', 'Cantidad', 'Stock Antes', 'Stock Después']],
        body: td,
        startY: 48,
        headStyles: { fillColor: [52, 152, 219] },
        styles: { fontSize: 8 }
    });

    let nombre = `solicitudes`;
    if (deptoFilter) nombre += `-${deptoFilter}`;
    if (mesFilter && anioFilter) nombre += `-${mesFilter}-${anioFilter}`;
    nombre += `.pdf`;

    doc.save(nombre);
    mostrarMensaje(`Exportadas ${solicitudes.length} solicitudes a PDF`, 'success');
}

/** Exporta a PDF las solicitudes agrupadas por departamento y mes. */
function exportarSolicitudesPDFPorDeptoMes() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');

    const solicitudes = movimientos.filter((m) => m.tipo === 'salida');

    const agrupado = {};
    solicitudes.forEach((s) => {
        if (!s.fechaHora || !s.departamento) return;
        const fecha = parseFechaLocal(s.fechaHora);
        const depto = s.departamento || 'Sin departamento';
        const mes = fecha.getMonth() + 1;
        const anio = fecha.getFullYear();
        const claveMes = `${anio}-${String(mes).padStart(2, '0')}`;

        if (!agrupado[depto]) agrupado[depto] = {};
        if (!agrupado[depto][claveMes]) {
            agrupado[depto][claveMes] = { anio, mes, solicitudes: [] };
        }
        agrupado[depto][claveMes].solicitudes.push(s);
    });

    const deptosOrdenados = Object.keys(agrupado).sort();

    let yPos = 15;
    doc.setFontSize(16);
    doc.text('Reporte de Solicitudes por Departamento y Mes', 14, yPos);
    yPos += 10;
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, yPos);
    yPos += 10;

    for (const depto of deptosOrdenados) {
        const mesesDepto = agrupado[depto];
        const mesesOrdenados = Object.keys(mesesDepto).sort();

        for (const claveMes of mesesOrdenados) {
            const info = mesesDepto[claveMes];
            const nombreMes = MESES[info.mes - 1];
            const solicitudesMes = info.solicitudes.sort((a, b) => parseFechaLocal(a.fechaHora) - parseFechaLocal(b.fechaHora));

            if (yPos > 250) {
                doc.addPage();
                yPos = 20;
            }

            doc.setFontSize(12);
            doc.setTextColor(41, 128, 185);
            doc.text(`${depto} - ${nombreMes} ${info.anio}`, 14, yPos);
            yPos += 6;

            const totalUnidadesMes = solicitudesMes.reduce((sum, s) => sum + (parseFloat(s.cantidad) || 0), 0);
            doc.setFontSize(9);
            doc.setTextColor(100);
            doc.text(
                `Total solicitudes: ${solicitudesMes.length} | Total unidades: ${totalUnidadesMes.toFixed(2)}`,
                14,
                yPos
            );
            yPos += 6;

            const td = solicitudesMes.map((s) => {
                const { antes: stockAntes, despues: stockDespues } = obtenerStockMovimiento(s);

                return [
                    s.fechaHora.split(' ')[0] || '',
                    s.usuario || '',
                    obtenerNombreProductoMovimiento(s),
                    (parseFloat(s.cantidad) || 0).toFixed(2),
                    stockAntes.toFixed(2),
                    stockDespues.toFixed(2)
                ];
            });

            doc.autoTable({
                startY: yPos,
                head: [['Fecha', 'Usuario', 'Producto', 'Cantidad', 'Stock Antes', 'Stock Después']],
                body: td,
                headStyles: { fillColor: [52, 152, 219] },
                styles: { fontSize: 7 },
                margin: { left: 14 },
                didDrawPage: (data) => {
                    yPos = data.cursor.y;
                }
            });
            yPos += 5;
        }
    }

    doc.save('solicitudes-por-departamento-mes.pdf');
    mostrarMensaje('PDF exportado agrupado por departamento y mes', 'success');
}

/** Crea 15 salidas de demostración descontando stock real mediante transacciones. */
async function cargarDatosDemoSolicitudes() {
    const activos = productos.filter(esProductoActivo);
    if (activos.length === 0) {
        mostrarMensaje('No hay productos activos en el inventario. Cree algunos productos primero.', 'warning');
        return;
    }

    const fechas = [
        '2026-06-01 09:30:00',
        '2026-06-02 14:15:00',
        '2026-06-03 11:00:00',
        '2026-06-04 10:45:00',
        '2026-06-05 16:20:00',
        '2026-06-06 08:30:00',
        '2026-06-07 13:15:00',
        '2026-06-08 09:45:00',
        '2026-06-09 15:30:00',
        '2026-06-10 10:00:00'
    ];
    const departamentosDemo = ['Administración', 'RRHH', 'Sistemas', 'Flota', 'Almacén', 'Tesorería'];
    const usuariosDemo = [
        'Carlos López',
        'María García',
        'Juan Pérez',
        'Ana Rodríguez',
        'Luis Martínez',
        'Laura Sánchez'
    ];

    const { runTransaction, doc, collection } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const boton = document.getElementById('cargarDatosDemo');
    if (boton) boton.disabled = true;
    let guardados = 0;

    try {
        for (let i = 0; i < 15; i++) {
            const producto = activos[Math.floor(Math.random() * activos.length)];
            const cantidad = Math.floor(Math.random() * 50) + 1;
            const fecha = fechas[Math.floor(Math.random() * fechas.length)];
            const depto = departamentosDemo[Math.floor(Math.random() * departamentosDemo.length)];
            const usuario = usuariosDemo[Math.floor(Math.random() * usuariosDemo.length)];
            try {
                await runTransaction(db, async (transaction) => {
                    const productoRef = doc(db, 'productos', producto.firebaseId);
                    const contadorRef = doc(db, 'contadores', 'movimientos');
                    const movimientoRef = doc(collection(db, 'movimientos'));
                    const productoSnap = await transaction.get(productoRef);
                    const contadorSnap = await transaction.get(contadorRef);
                    if (!productoSnap.exists()) throw new Error('El producto ya no existe');
                    const prod = normalizarProducto(productoSnap.data(), producto.firebaseId);
                    if (!esProductoActivo(prod)) throw new Error('Producto desactivado');
                    const utActual = calcularUnidadesTotales(prod);
                    if (utActual < cantidad) throw new Error('Stock insuficiente');
                    const cantidadDemo = redondearNumero(cantidad, PRECISION_DECIMALES_STOCK);
                    const nut = redondearNumero(utActual - cantidadDemo, PRECISION_DECIMALES_STOCK);
                    const ns = calcularStockDesdeUnidades(prod, nut);
                    const nuevoMovId = calcularSiguienteId(contadorSnap, maxMovimientoIdLocal());
                    const ahora = new Date().toISOString();
                    transaction.set(contadorRef, { valor: nuevoMovId }, { merge: true });
                    transaction.update(productoRef, { stock: ns, updatedAt: ahora });
                    transaction.set(movimientoRef, {
                        id: nuevoMovId,
                        fechaHora: formatearFechaHora(parseFechaLocal(fecha)),
                        tipo: 'salida',
                        productoId: obtenerIdProductoParaMovimiento(prod),
                        producto: prod.nombre,
                        cantidad: cantidadDemo,
                        stockAntes: utActual,
                        stockDespues: nut,
                        departamento: depto,
                        usuario: usuario,
                        observaciones: `Solicitud de ${cantidad} unidades para ${depto}`,
                        responsable: 'Admin Sistema',
                        createdAt: ahora
                    });
                });
                guardados++;
            } catch (errorDemo) {
                console.warn('Solicitud demo omitida:', errorDemo.message);
            }
        }
        if (guardados > 0) mostrarMensaje(`Se cargaron ${guardados} solicitudes de demostración`, 'success');
        else mostrarMensaje('No se pudo cargar ninguna solicitud demo (stock insuficiente)', 'warning');
    } finally {
        if (boton) boton.disabled = false;
    }
}

// ============================================================================
// 10. MOVIMIENTOS Y AJUSTES DE STOCK
// ============================================================================

/** Lee los filtros activos de la sección de movimientos (tipo, departamento, categoría, producto y fechas). */
function obtenerFiltrosMovimientos() {
    return {
        tipo: document.getElementById('filterMovimiento')?.value || '',
        departamento: document.getElementById('filterMovDept')?.value || '',
        categoria: document.getElementById('filterMovCategoria')?.value || '',
        producto: document.getElementById('filterMovProducto')?.value || '',
        fechaInicio: document.getElementById('filterMovFechaInicio')?.value || '',
        fechaFin: document.getElementById('filterMovFechaFin')?.value || ''
    };
}

/** Devuelve los movimientos que cumplen los filtros indicados (tipo, departamento, categoría, producto y rango de fechas). */
function filtrarMovimientos({
    tipo = '',
    departamento = '',
    categoria = '',
    producto = '',
    fechaInicio = '',
    fechaFin = ''
} = {}) {
    return movimientos.filter((m) => {
        const coincideTipo = tipo === '' || m.tipo === tipo;
        const coincideDepto = departamento === '' || m.departamento === departamento;
        const coincideProducto = !producto || movimientoCoincideProducto(m, producto);
        const coincideCategoria = categoria === '' || obtenerCategoriaMovimiento(m) === categoria;
        const coincideFecha = movimientoCoincideRangoFechas(m, fechaInicio, fechaFin);
        return coincideTipo && coincideCategoria && coincideDepto && coincideProducto && coincideFecha;
    });
}

/** Mantiene la selección de producto del filtro de movimientos; solo descarta ids que ya no existen. */
function cargarProductosEnFiltroMovimiento() {
    const input = document.getElementById('filterMovProductoInput');
    const hidden = document.getElementById('filterMovProducto');
    if (!input || !hidden) return;
    // El texto escrito por el usuario se conserva; si el id oculto ya no existe, se filtra por el texto.
    if (hidden.value && !buscarProductoPorId(hidden.value)) hidden.value = '';
}

/** Rellena los selectores de departamento de movimientos y del consolidado de salidas. */
function cargarDepartamentosFiltros() {
    if (!document.getElementById('filterMovDept')) return;
    const opciones = obtenerOpcionesDepartamentos();
    renderizarCatalogoSelect('filterMovDept', opciones, 'Todos los Departamentos');
    renderizarCatalogoSelect('consDepto', opciones, 'Todos');
}

/** Restablece todos los filtros de movimientos y refresca la tabla. */
function limpiarFiltrosMovimientos() {
    document.getElementById('filterMovimiento').value = '';
    document.getElementById('filterMovCategoria').value = '';
    document.getElementById('filterMovDept').value = '';
    document.getElementById('filterMovProducto').value = '';
    document.getElementById('filterMovProductoInput').value = '';
    document.getElementById('filterMovFechaInicio').value = '';
    document.getElementById('filterMovFechaFin').value = '';
    actualizarTablaMovimientos();
}

/** Filtra y dibuja la tabla de movimientos con sus botones de edición y eliminación. */
function actualizarTablaMovimientos() {
    const tb = document.getElementById('movimientosTableBody');
    if (!tb || !esSeccionVisible('movimientos')) return;

    const mf = filtrarMovimientos(obtenerFiltrosMovimientos());
    ordenarPorFechaDescendente(mf);

    tb.innerHTML = '';
    if (mf.length === 0) {
        tb.innerHTML =
            '<tr><td colspan="9" style="text-align:center;padding:20px;">No hay movimientos con los filtros seleccionados</td></tr>';
        return;
    }

    const tipos = {
        entrada: { texto: 'Entrada', color: '#27ae60' },
        salida: { texto: 'Salida', color: '#e74c3c' },
        ajuste: { texto: 'Ajuste', color: '#f39c12' },
        reposicion: { texto: 'Reposición', color: '#9b59b6' }
    };

    mf.forEach((m) => {
        const tipo =
            m.tipo === 'ajuste'
                ? { texto: obtenerTextoMovimiento(m), color: movimientoSumaStock(m) ? '#f39c12' : '#e67e22' }
                : tipos[m.tipo] || { texto: m.tipo, color: '#666' };
        const cantidadMov = parseFloat(m.cantidad) || 0;

        const row = tb.insertRow();
                    const movimientoId = obtenerIdentificadorMovimiento(m);
                    row.innerHTML = `
            <td>${escapeHtml(m.fechaHora || '-')}</td>
            <td><span style="color:${tipo.color};font-weight:600;">${escapeHtml(tipo.texto)}</span></td>
            <td>${escapeHtml(obtenerNombreProductoMovimiento(m))}</td>
            <td>${cantidadMov.toFixed(2)} und</td>
            <td>${escapeHtml(m.departamento || '-')}</td>
            <td>${escapeHtml(m.usuario || '-')}</td>
            <td>${escapeHtml(m.observaciones || '-')}</td>
            <td>${escapeHtml(m.responsable || 'Admin')}</td>
            <td>
                <div class="action-buttons">
                    <button class="btn-action btn-edit-mov" data-id="${escapeHtml(movimientoId)}"><i class="fas fa-edit"></i> Editar</button>
                    <button class="btn-action btn-delete-mov" data-id="${escapeHtml(movimientoId)}"><i class="fas fa-trash"></i> Eliminar</button>
                </div>
            </td>
        `;
    });

    document
        .querySelectorAll('.btn-edit-mov')
        .forEach((b) => b.addEventListener('click', () => editarMovimiento(b.dataset.id)));
    document
        .querySelectorAll('.btn-delete-mov')
        .forEach((b) => b.addEventListener('click', () => confirmarEliminacionMovimiento(b.dataset.id)));
}

/** Exporta a Excel los movimientos filtrados. */
function exportarMovimientosExcel() {
    const filtros = obtenerFiltrosMovimientos();
    const { fechaInicio, fechaFin } = filtros;
    const mf = filtrarMovimientos(filtros);
    mf.sort((a, b) => parseFechaLocal(b.fechaHora) - parseFechaLocal(a.fechaHora));

    if (mf.length === 0) {
        mostrarMensaje('No hay movimientos para exportar con los filtros seleccionados', 'warning');
        return;
    }

    const data = mf.map((m) => ({
        Fecha_Hora: m.fechaHora || '',
        Tipo: obtenerTextoMovimiento(m),
        Producto: obtenerNombreProductoMovimiento(m),
        Cantidad_Unidades: typeof m.cantidad === 'number' ? m.cantidad.toFixed(2) : m.cantidad || '0',
        Departamento: m.departamento || '-',
        Usuario: m.usuario || '-',
        Observaciones: m.observaciones || '-',
        Responsable: m.responsable || 'Admin'
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Movimientos');

    let nombreArchivo = `movimientos`;
    if (fechaInicio && fechaFin) nombreArchivo += `_${fechaInicio}_a_${fechaFin}`;
    else if (fechaInicio) nombreArchivo += `_${fechaInicio}`;
    nombreArchivo += `.xlsx`;

    XLSX.writeFile(wb, nombreArchivo);
    mostrarMensaje(`Exportados ${mf.length} movimientos a Excel`, 'success');
}

/** Exporta a PDF los movimientos filtrados. */
function exportarMovimientosPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');

    const filtros = obtenerFiltrosMovimientos();
    const {
        tipo: tipoFiltro,
        departamento: deptoFiltro,
        categoria: categoriaFiltro,
        producto: productoFiltro,
        fechaInicio,
        fechaFin
    } = filtros;
    const mf = filtrarMovimientos(filtros);
    mf.sort((a, b) => parseFechaLocal(b.fechaHora) - parseFechaLocal(a.fechaHora));

    if (mf.length === 0) {
        mostrarMensaje('No hay movimientos para exportar con los filtros seleccionados', 'warning');
        return;
    }

    doc.setFontSize(16);
    doc.text('Reporte de Movimientos', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, 23);

    let filtrosTexto = '';
    if (tipoFiltro) {
        filtrosTexto += `Tipo: ${tipoFiltro === 'entrada' ? 'Entradas' : tipoFiltro === 'salida' ? 'Salidas' : tipoFiltro === 'reposicion' ? 'Reposiciones' : tipoFiltro === 'ajuste' ? 'Ajustes' : tipoFiltro} | `;
    }
    if (categoriaFiltro) {
        filtrosTexto += `Categoría: ${CATEGORIAS_TEXTO_REPORTE[categoriaFiltro] || categoriaFiltro} | `;
    }
    if (deptoFiltro) filtrosTexto += `Departamento: ${deptoFiltro} | `;
    const producto = String(productoFiltro || '');
    if (producto) filtrosTexto += `Producto: ${producto} | `;
    if (fechaInicio && fechaFin) filtrosTexto += `Período: ${fechaInicio} al ${fechaFin}`;
    else if (fechaInicio) filtrosTexto += `Fecha: ${fechaInicio}`;
    else filtrosTexto += 'Todos los períodos';
    doc.text(filtrosTexto, 14, 31);

    const td = mf.map((m) => [
        m.fechaHora || '',
        obtenerTextoMovimiento(m),
        obtenerNombreProductoMovimiento(m),
        typeof m.cantidad === 'number' ? m.cantidad.toFixed(2) : m.cantidad || '0',
        m.departamento || '-',
        m.usuario || '-',
        (m.observaciones || '-').substring(0, 50)
    ]);

    doc.autoTable({
        head: [['Fecha/Hora', 'Tipo', 'Producto', 'Cantidad (Und)', 'Departamento', 'Usuario', 'Observaciones']],
        body: td,
        startY: 40,
        headStyles: { fillColor: [52, 152, 219] },
        styles: { fontSize: 8 },
        columnStyles: {
            0: { cellWidth: 30 },
            1: { cellWidth: 20 },
            2: { cellWidth: 40 },
            3: { cellWidth: 20 },
            4: { cellWidth: 25 },
            5: { cellWidth: 25 },
            6: { cellWidth: 50 }
        }
    });

    let nombreArchivo = `movimientos`;
    if (fechaInicio && fechaFin) nombreArchivo += `_${fechaInicio}_a_${fechaFin}`;
    else if (fechaInicio) nombreArchivo += `_${fechaInicio}`;
    nombreArchivo += `.pdf`;

    doc.save(nombreArchivo);
    mostrarMensaje(`Exportados ${mf.length} movimientos a PDF`, 'success');
}

/** Abre el modal para aplicar un ajuste manual (entrada o salida) al stock de un producto activo. */
function ajustarStock(pid) {
    const p = buscarProductoPorId(pid);
    if (!p || !esProductoActivo(p)) {
        mostrarMensaje('Producto no disponible o desactivado', 'warning');
        return;
    }
    currentAdjustId = obtenerIdentificadorProducto(p);
    restablecerFormularioAjusteStock();
    const ut = calcularUnidadesTotales(p);
    document.getElementById('adjustProductName').value = p.nombre;
    document.getElementById('adjustCurrentStock').value = obtenerEquivalencia(p, ut);
    document.getElementById('adjustStockForm').onsubmit = (e) => {
        e.preventDefault();
        aplicarAjusteStock();
    };
    abrirModal('adjustModal', '#adjustQuantity');
}

/** Aplica el ajuste de stock y registra el movimiento correspondiente en una sola transacción. */
async function aplicarAjusteStock() {
    const p = buscarProductoPorId(currentAdjustId);
    if (!p) {
        mostrarMensaje('Producto no encontrado', 'error');
        cerrarModal();
        return;
    }
    const t = document.getElementById('adjustType').value;
    const cant = parseFloat(document.getElementById('adjustQuantity').value);
    const mot = document.getElementById('adjustReason').value.trim();
    if (isNaN(cant) || cant <= 0 || !mot) {
        mostrarMensaje('Complete todos los campos', 'error');
        return;
    }
    if (t !== 'entrada' && t !== 'salida') {
        mostrarMensaje('Tipo de ajuste inválido', 'error');
        return;
    }

    const { runTransaction, doc, collection } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const productoRef = doc(db, 'productos', p.firebaseId);
    const contadorRef = doc(db, 'contadores', 'movimientos');
    const movimientoRef = doc(collection(db, 'movimientos'));
    const boton = document.querySelector('#adjustStockForm button[type="submit"]');
    if (boton) boton.disabled = true;

    try {
        let mensajeExito = '';
        await runTransaction(db, async (transaction) => {
            const productoSnap = await transaction.get(productoRef);
            const contadorSnap = await transaction.get(contadorRef);
            if (!productoSnap.exists()) throw new Error('El producto ya no existe');
            const producto = normalizarProducto(productoSnap.data(), p.firebaseId);
            if (!esProductoActivo(producto)) throw new Error('El producto está desactivado');

            const ua = calcularUnidadesTotales(producto);
            const cantidadAjuste = redondearNumero(cant, PRECISION_DECIMALES_STOCK);
            let nu;
            if (t === 'entrada') {
                nu = redondearNumero(ua + cantidadAjuste, PRECISION_DECIMALES_STOCK);
            } else {
                if (cantidadAjuste > ua + 0.001) throw new Error(`Stock insuficiente: ${ua.toFixed(2)} unidades`);
                nu = redondearNumero(ua - cantidadAjuste, PRECISION_DECIMALES_STOCK);
            }
            if (nu < -0.001) throw new Error('El ajuste dejaría stock negativo');

            const ns = calcularStockDesdeUnidades(producto, nu);
            const nuevoMovId = calcularSiguienteId(contadorSnap, maxMovimientoIdLocal());
            const ahora = new Date().toISOString();
            const movimiento = {
                id: nuevoMovId,
                fechaHora: formatearFechaHora(),
                tipo: 'ajuste',
                direccion: t,
                productoId: obtenerIdProductoParaMovimiento(producto),
                producto: producto.nombre,
                cantidad: cantidadAjuste,
                stockAntes: ua,
                stockDespues: nu,
                departamento: 'Almacén',
                usuario: 'N/A',
                observaciones: mot,
                responsable: 'Admin Sistema',
                createdAt: ahora
            };

            transaction.set(contadorRef, { valor: nuevoMovId }, { merge: true });
            transaction.update(productoRef, { stock: ns, updatedAt: ahora });
            transaction.set(movimientoRef, movimiento);
            mensajeExito = `Ajuste aplicado. Nuevo stock: ${obtenerEquivalencia(producto, nu)}`;
        });
        mostrarMensaje(mensajeExito || 'Ajuste aplicado', 'success');
        cerrarModal();
    } catch (e) {
        console.error('Error al aplicar ajuste:', e);
        mostrarMensaje(e.message || 'Error al aplicar ajuste', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

/** Abre el modal de edición de un movimiento con sus datos actuales. */
function editarMovimiento(id) {
    const mov = buscarMovimientoPorId(id);
    if (!mov) {
        mostrarMensaje('Movimiento no encontrado', 'error');
        return;
    }
    currentMovEditId = obtenerIdentificadorMovimiento(mov);

    // Llenar el formulario del modal
    document.getElementById('editMovProducto').value = obtenerNombreProductoMovimiento(mov);
    const tipoTexto =
        mov.tipo === 'entrada'
            ? 'Entrada (+)'
            : mov.tipo === 'salida'
              ? 'Salida (-)'
              : mov.tipo === 'reposicion'
                ? 'Reposición'
                : mov.tipo === 'ajuste'
                  ? movimientoSumaStock(mov)
                      ? 'Ajuste (Entrada +)'
                      : 'Ajuste (Salida -)'
                  : mov.tipo;
    document.getElementById('editMovTipo').value = tipoTexto;
    document.getElementById('editMovCantidad').value =
        typeof mov.cantidad === 'number' ? mov.cantidad.toFixed(2) : mov.cantidad || 0;
    document.getElementById('editMovDepartamento').value = mov.departamento || '';
    document.getElementById('editMovUsuario').value = mov.usuario || '';
    document.getElementById('editMovObservaciones').value = mov.observaciones || '';

    // Siempre se reemplaza la fecha (vacía si el movimiento no tiene una fecha parseable) para no reutilizar la anterior.
    document.getElementById('editMovFechaHora').value = formatearFechaHoraInput(mov.fechaHora) || '';

    // Configurar submit del formulario
    document.getElementById('editMovForm').onsubmit = async (e) => {
        e.preventDefault();
        await guardarCambiosMovimiento();
    };
    abrirModal('editMovModal', '#editMovCantidad');
}

/** Actualiza un movimiento y corrige el stock del producto en una sola transacción. */
async function guardarCambiosMovimiento() {
    const mov = buscarMovimientoPorId(currentMovEditId);
    if (!mov) {
        mostrarMensaje('Movimiento no encontrado', 'error');
        return;
    }

    const nuevaCantidad = parseFloat(document.getElementById('editMovCantidad').value);
    const departamento = document.getElementById('editMovDepartamento').value.trim();
    const usuario = document.getElementById('editMovUsuario').value.trim();
    const observaciones = document.getElementById('editMovObservaciones').value.trim();
    const fechaHoraInput = document.getElementById('editMovFechaHora').value;

    if (isNaN(nuevaCantidad) || nuevaCantidad < 0) {
        mostrarMensaje('Cantidad inválida', 'error');
        return;
    }

    const fechaHora = fechaHoraInput ? formatearFechaHora(fechaHoraInput) : mov.fechaHora || formatearFechaHora();
    const producto = obtenerProductoDeMovimiento(mov);
    const { runTransaction, doc } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const movimientoRef = doc(db, 'movimientos', mov.firebaseId);
    const productoRef = producto ? doc(db, 'productos', producto.firebaseId) : null;
    const boton = document.querySelector('#editMovForm button[type="submit"]');
    if (boton) boton.disabled = true;

    try {
        await runTransaction(db, async (transaction) => {
            const movimientoSnap = await transaction.get(movimientoRef);
            const productoSnap = productoRef ? await transaction.get(productoRef) : null;
            if (!movimientoSnap.exists()) throw new Error('El movimiento ya no existe');
            const movActual = movimientoSnap.data();
            const cantidadNueva = redondearNumero(nuevaCantidad, PRECISION_DECIMALES_STOCK);
            const cantidadAnterior = redondearNumero(parseFloat(movActual.cantidad) || 0, PRECISION_DECIMALES_STOCK);
            const diferencia = redondearNumero(cantidadNueva - cantidadAnterior, PRECISION_DECIMALES_STOCK);
            const ahora = new Date().toISOString();

            if (productoRef && Math.abs(diferencia) > 0.001) {
                if (!productoSnap || !productoSnap.exists()) throw new Error('El producto asociado ya no existe');
                const productoActual = normalizarProducto(productoSnap.data(), producto.firebaseId);
                const unidadesActuales = calcularUnidadesTotales(productoActual);
                const delta = movimientoSumaStock(movActual) ? diferencia : -diferencia;
                const nuevasUnidades = redondearNumero(unidadesActuales + delta, PRECISION_DECIMALES_STOCK);
                if (nuevasUnidades < -0.001) throw new Error('La cantidad resultante dejaría stock negativo');
                const nuevoStock = calcularStockDesdeUnidades(productoActual, nuevasUnidades);
                transaction.update(productoRef, { stock: nuevoStock, updatedAt: ahora });
            }

            const updates = {
                cantidad: cantidadNueva,
                fechaHora: fechaHora,
                departamento: departamento,
                usuario: usuario,
                observaciones: observaciones,
                updatedAt: ahora
            };
            transaction.update(movimientoRef, updates);
        });

        mostrarMensaje('Movimiento actualizado correctamente', 'success');
        cerrarModal();
    } catch (e) {
        console.error('Error al actualizar movimiento:', e);
        mostrarMensaje(e.message || 'Error al actualizar movimiento', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

/** Abre el modal de confirmación para eliminar un movimiento. */
function confirmarEliminacionMovimiento(id) {
    currentMovEditId = id;
    abrirModal('confirmMovModal', '#cancelMovDelete');
}

/** Elimina un movimiento y revierte su efecto real sobre el stock del producto en una transacción. */
async function eliminarMovimiento() {
    const mov = buscarMovimientoPorId(currentMovEditId);
    if (!mov) {
        mostrarMensaje('Movimiento no encontrado', 'error');
        cerrarModal();
        return;
    }
    const p = obtenerProductoDeMovimiento(mov);
    const { runTransaction, doc } = window.firebaseFunctions;
    const db = window.firebaseDB;
    const movimientoRef = doc(db, 'movimientos', mov.firebaseId);
    const productoRef = p ? doc(db, 'productos', p.firebaseId) : null;
    const boton = document.getElementById('confirmMovDelete');
    if (boton) boton.disabled = true;

    try {
        await runTransaction(db, async (transaction) => {
            const movimientoSnap = await transaction.get(movimientoRef);
            const productoSnap = productoRef ? await transaction.get(productoRef) : null;
            if (!movimientoSnap.exists()) throw new Error('El movimiento ya no existe');
            const movActual = movimientoSnap.data();
            const cantidad = redondearNumero(parseFloat(movActual.cantidad) || 0, PRECISION_DECIMALES_STOCK);
            const ahora = new Date().toISOString();

            if (productoRef && productoSnap && productoSnap.exists()) {
                const producto = normalizarProducto(productoSnap.data(), p.firebaseId);
                const ua = calcularUnidadesTotales(producto);
                const nu = redondearNumero(
                    movimientoSumaStock(movActual) ? ua - cantidad : ua + cantidad,
                    PRECISION_DECIMALES_STOCK
                );
                if (nu < -0.001) throw new Error('No se puede eliminar: dejaría stock negativo');
                const ns = calcularStockDesdeUnidades(producto, nu);
                transaction.update(productoRef, { stock: ns, updatedAt: ahora });
            }
            transaction.delete(movimientoRef);
        });

        mostrarMensaje('Movimiento eliminado', 'success');
        cerrarModal();
    } catch (error) {
        console.error('Error al eliminar movimiento:', error);
        mostrarMensaje(error.message || 'Error al eliminar movimiento', 'error');
    } finally {
        if (boton) boton.disabled = false;
    }
}

// ============================================================================
// 11. CONSOLIDADOS
// ============================================================================

/** Lee los filtros del consolidado de salidas (departamento, producto y usuario). */
function obtenerFiltrosConsolidadoSalidas() {
    return {
        depto: document.getElementById('consDepto').value,
        producto: document.getElementById('consProducto').value,
        usuario: document.getElementById('consUsuario').value.trim()
    };
}

/**
 * Valida un rango personalizado de fechas locales. Devuelve null si falta alguna fecha,
 * si son inválidas o si la fecha fin es anterior a la fecha inicio (avisando cuando advertirSiFalta es true).
 * @returns {{inicio: Date, fin: Date}|null}
 */
function obtenerRangoPersonalizadoFechas(inicioTexto, finTexto, advertirSiFalta = false) {
    if (!inicioTexto || !finTexto) {
        if (advertirSiFalta) mostrarMensaje('Seleccione la fecha de inicio y la fecha fin', 'warning');
        return null;
    }
    const inicio = parseFechaLocalSegura(inicioTexto);
    const fin = parseFechaLocalSegura(finTexto);
    if (!inicio || !fin) {
        if (advertirSiFalta) mostrarMensaje('Rango de fechas inválido', 'warning');
        return null;
    }
    inicio.setHours(0, 0, 0, 0);
    fin.setHours(23, 59, 59, 999);
    if (fin < inicio) {
        if (advertirSiFalta) mostrarMensaje('La fecha fin debe ser mayor o igual a la fecha inicio', 'warning');
        return null;
    }
    return { inicio, fin };
}

/**
 * Calcula el rango de fechas del consolidado de salidas según el período seleccionado.
 * En rango personalizado devuelve null si faltan fechas, son inválidas o fin < inicio.
 * @returns {{inicio: Date|null, fin: Date|null}|null}
 */
function obtenerRangoConsolidadoSalidas(advertirSiFalta = false) {
    const periodo = document.getElementById('consPeriodo').value;
    const hoy = new Date();
    let inicio = null;
    let fin = null;

    if (periodo === 'mes') {
        inicio = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
        fin = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (periodo === 'quincena1') {
        inicio = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
        fin = new Date(hoy.getFullYear(), hoy.getMonth(), 15, 23, 59, 59, 999);
    } else if (periodo === 'quincena2') {
        inicio = new Date(hoy.getFullYear(), hoy.getMonth(), 16);
        fin = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (periodo === 'rango') {
        const inicioTexto = document.getElementById('consFechaInicio').value;
        const finTexto = document.getElementById('consFechaFin').value;
        const rangoPersonalizado = obtenerRangoPersonalizadoFechas(inicioTexto, finTexto, advertirSiFalta);
        if (!rangoPersonalizado) return null;
        inicio = rangoPersonalizado.inicio;
        fin = rangoPersonalizado.fin;
    }

    return { inicio, fin };
}

/** Filtra las salidas del consolidado por rango de fechas, departamento, producto y usuario (sin distinguir tildes en el usuario). */
function filtrarSalidasConsolidado({ inicio = null, fin = null, depto = '', producto = '', usuario = '' } = {}) {
    let salidas = movimientos.filter((m) => m.tipo === 'salida');

    if (inicio || fin) {
        salidas = salidas.filter((s) => {
            const fecha = parseFechaLocalSegura(s.fechaHora);
            if (!fecha) return false;
            if (inicio && fecha < inicio) return false;
            if (fin && fecha > fin) return false;
            return true;
        });
    }
    if (depto) salidas = salidas.filter((s) => s.departamento === depto);
    if (producto) salidas = salidas.filter((s) => movimientoCoincideProducto(s, producto));
    if (usuario) {
        const usuarioNorm = normalizarTexto(usuario);
        salidas = salidas.filter((s) => normalizarTexto(s.usuario).includes(usuarioNorm));
    }

    return salidas;
}

/** Restablece las tarjetas resumen del consolidado de salidas cuando no hay un rango válido. */
function restablecerResumenConsolidadoSalidas() {
    const registros = document.getElementById('consTotalRegistros');
    const unidades = document.getElementById('consTotalUnidades');
    const top = document.getElementById('consTopProducto');
    if (registros) registros.textContent = '0';
    if (unidades) unidades.textContent = '0';
    if (top) top.textContent = '-';
}

/** Filtra y dibuja el consolidado de salidas por artículo junto con sus totales y el producto destacado. */
function cargarConsolidado(advertirSiFalta = true) {
    if (!esSeccionVisible('consolidado')) return;
    const advertir = advertirSiFalta !== false;
    const rango = obtenerRangoConsolidadoSalidas(advertir);
    const tbody = document.getElementById('consolidadoTableBody');
    if (!rango) {
        restablecerResumenConsolidadoSalidas();
        if (tbody) {
            tbody.innerHTML =
                '<tr><td colspan="7" style="text-align:center;">Seleccione un rango de fechas válido y presione "Filtrar"</td></tr>';
        }
        return;
    }

    const filtros = obtenerFiltrosConsolidadoSalidas();
    const salidas = filtrarSalidasConsolidado({ ...rango, ...filtros });
    ordenarPorFechaDescendente(salidas);

    document.getElementById('consTotalRegistros').textContent = salidas.length;
    const totalUnidades = salidas.reduce((sum, s) => sum + (parseFloat(s.cantidad) || 0), 0);
    document.getElementById('consTotalUnidades').textContent = totalUnidades.toFixed(2);

    const porProducto = new Map();
    salidas.forEach((s) => {
        const clave = obtenerClaveProductoMovimiento(s);
        const nombre = obtenerNombreProductoMovimiento(s);
        const acumulado = porProducto.get(clave) || { nombre, cantidad: 0 };
        acumulado.nombre = nombre;
        acumulado.cantidad += parseFloat(s.cantidad) || 0;
        porProducto.set(clave, acumulado);
    });
    let topProducto = '-';
    let topCantidad = 0;
    porProducto.forEach(({ nombre, cantidad }) => {
        if (cantidad > topCantidad) {
            topCantidad = cantidad;
            topProducto = nombre;
        }
    });
    document.getElementById('consTopProducto').textContent =
        topProducto !== '-' ? (topProducto.length > 20 ? `${topProducto.substring(0, 20)}...` : topProducto) : '-';

    if (salidas.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;">No hay salidas</td></tr>';
        return;
    }

    tbody.innerHTML = '';
    salidas.forEach((s) => {
        const producto = obtenerProductoDeMovimiento(s);
        const cantidad = parseFloat(s.cantidad) || 0;
        const equivalencia = producto ? obtenerEquivalencia(producto, cantidad) : `${cantidad.toFixed(2)} unidades`;
        const row = tbody.insertRow();
        row.innerHTML = `
            <td>${escapeHtml(s.fechaHora || '-')}</td>
            <td>${escapeHtml(s.departamento || '-')}</td>
            <td>${escapeHtml(s.usuario || '-')}</td>
            <td>${escapeHtml(obtenerNombreProductoMovimiento(s))}</td>
            <td>${cantidad.toFixed(2)}</td>
            <td>${escapeHtml(equivalencia)}</td>
            <td>${escapeHtml(s.observaciones || '-')}</td>
        `;
    });
}

/** Exporta a PDF el consolidado de salidas por artículo. */
function exportarConsolidadoPDF() {
    const rango = obtenerRangoConsolidadoSalidas(true);
    if (!rango) return;

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');
    const periodo = document.getElementById('consPeriodo').value;
    const filtros = obtenerFiltrosConsolidadoSalidas();
    const salidas = filtrarSalidasConsolidado({ ...rango, ...filtros });

    doc.setFontSize(16);
    doc.text('Consolidado de Salidas por Artículo', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, 23);

    let textoPeriodo = 'Período: ';
    if (periodo === 'mes') textoPeriodo += 'Mes Actual';
    else if (periodo === 'quincena1') textoPeriodo += 'Primera Quincena';
    else if (periodo === 'quincena2') textoPeriodo += 'Segunda Quincena';
    else textoPeriodo += `Rango Personalizado (${formatearFechaHora(rango.inicio).split(' ')[0]} al ${formatearFechaHora(rango.fin).split(' ')[0]})`;
    if (filtros.depto) textoPeriodo += ` | Depto: ${filtros.depto}`;
    doc.text(textoPeriodo, 14, 31);

    const totalUnidades = salidas.reduce((sum, s) => sum + (parseFloat(s.cantidad) || 0), 0);
    doc.text(`Total registros: ${salidas.length} | Total unidades: ${totalUnidades.toFixed(2)}`, 14, 39);

    const td = salidas.map((s) => {
        const producto = obtenerProductoDeMovimiento(s);
        const cantidad = parseFloat(s.cantidad) || 0;
        const equivalencia = producto ? obtenerEquivalencia(producto, cantidad) : `${cantidad.toFixed(2)} unidades`;
        return [
            s.fechaHora || '',
            s.departamento || '',
            s.usuario || '',
            obtenerNombreProductoMovimiento(s),
            cantidad.toFixed(2),
            equivalencia,
            s.observaciones || ''
        ];
    });

    if (td.length === 0) {
        doc.text('No hay datos', 14, 50);
    } else {
        doc.autoTable({
            head: [['Fecha', 'Depto', 'Usuario', 'Producto', 'Cantidad', 'Equivalencia', 'Observaciones']],
            body: td,
            startY: 50,
            headStyles: { fillColor: [52, 152, 219] }
        });
    }

    doc.save(`consolidado-salidas-${fechaHoyLocal()}.pdf`);
    mostrarMensaje('Exportado a PDF', 'success');
}

/** Rellena el selector de departamentos del consolidado por departamento sin perder la selección actual. */
function cargarDepartamentosEnSelectDepto() {
    renderizarCatalogoSelect('consDeptoFiltro', obtenerOpcionesDepartamentos(), 'Todos los departamentos');
}

/**
 * Calcula el rango de fechas seleccionado para el consolidado por departamento.
 * En rango personalizado devuelve valido:false (y avisa si advertirSiFalta es true) si faltan fechas,
 * son inválidas o la fecha fin es anterior a la inicio.
 * @returns {{inicio: Date|null, fin: Date|null, valido: boolean}}
 */
function obtenerRangoFechasDepto(advertirSiFalta = false) {
    const per = document.getElementById('consDeptoPeriodo').value;
    const fic = document.getElementById('consDeptoFechaInicio').value;
    const ffc = document.getElementById('consDeptoFechaFin').value;
    const h = new Date();
    let i = null,
        f = null;
    switch (per) {
        case 'mes':
            i = new Date(h.getFullYear(), h.getMonth(), 1);
            f = new Date(h.getFullYear(), h.getMonth() + 1, 0, 23, 59, 59, 999);
            break;
        case 'mesAnterior':
            i = new Date(h.getFullYear(), h.getMonth() - 1, 1);
            f = new Date(h.getFullYear(), h.getMonth(), 0, 23, 59, 59, 999);
            break;
        case 'quincena1':
            i = new Date(h.getFullYear(), h.getMonth(), 1);
            f = new Date(h.getFullYear(), h.getMonth(), 15, 23, 59, 59, 999);
            break;
        case 'quincena2':
            i = new Date(h.getFullYear(), h.getMonth(), 16);
            f = new Date(h.getFullYear(), h.getMonth() + 1, 0, 23, 59, 59, 999);
            break;
        case 'rango': {
            const rangoPersonalizado = obtenerRangoPersonalizadoFechas(fic, ffc, advertirSiFalta);
            if (!rangoPersonalizado) return { inicio: null, fin: null, valido: false };
            i = rangoPersonalizado.inicio;
            f = rangoPersonalizado.fin;
            break;
        }
        default:
            break;
    }
    return { inicio: i, fin: f, valido: true };
}

/** Filtra las salidas del consolidado por departamento según rango de fechas, departamento y producto. */
function filtrarSalidasDepartamento({ inicio = null, fin = null, depto = '', producto = '' } = {}) {
    let salidas = movimientos.filter((m) => m.tipo === 'salida');

    if (inicio || fin) {
        salidas = salidas.filter((s) => {
            const fecha = parseFechaLocalSegura(s.fechaHora);
            if (!fecha) return false;
            if (inicio && fecha < inicio) return false;
            if (fin && fecha > fin) return false;
            return true;
        });
    }
    if (depto) salidas = salidas.filter((s) => s.departamento === depto);
    if (producto) salidas = salidas.filter((s) => movimientoCoincideProducto(s, producto));

    return salidas;
}

/**
 * Agrupa las salidas por producto y departamento, acumulando unidades totales.
 * Si el producto ya no existe, conserva la salida usando el nombre guardado como respaldo.
 * @returns {Array<{productoId: *, claveProducto: string, productoEncontrado: boolean, producto: string, codigo: string, unidad: string, unidadesPorMedida: number, unidadesPorBulto: number, departamento: string, totalUnidades: number}>}
 */
function agruparSalidasPorDepartamento(salidas) {
    const agrupado = {};
    salidas.forEach((s) => {
        const producto = obtenerProductoDeMovimiento(s);
        const claveProducto = obtenerClaveProductoMovimiento(s) || 'sin-producto';
        const clave = `${claveProducto}|${s.departamento || ''}`;
        if (!agrupado[clave]) {
            agrupado[clave] = {
                productoId: producto ? obtenerIdProductoParaMovimiento(producto) : s.productoId,
                claveProducto,
                productoEncontrado: !!producto,
                producto: obtenerNombreProductoMovimiento(s),
                codigo: producto ? producto.codigo || '-' : obtenerCodigoProductoMovimiento(s) || '-',
                unidad: producto ? producto.unidad : 'UND',
                unidadesPorMedida: producto ? producto.unidadesPorMedida || 1 : 1,
                unidadesPorBulto: producto ? producto.unidadesPorBulto || 1 : 1,
                departamento: s.departamento || '-',
                totalUnidades: 0
            };
        }
        agrupado[clave].totalUnidades += parseFloat(s.cantidad) || 0;
    });

    return Object.values(agrupado);
}

/** Devuelve el texto de equivalencia de un grupo del consolidado por departamento. */
function obtenerEquivalenciaItemDepartamento(item) {
    const total = Number(item.totalUnidades) || 0;
    if (!item.productoEncontrado) return `${total.toFixed(2)} unidades`;
    if (item.unidad === 'BULTO') {
        return `${(total / (item.unidadesPorBulto || 1)).toFixed(2)} bultos (${total.toFixed(2)} und)`;
    }
    return `${(total / (item.unidadesPorMedida || 1)).toFixed(2)} ${item.unidad} (${total.toFixed(2)} und)`;
}

/** Dibuja el consolidado por departamento con sus contadores y total general. */
function actualizarConsolidadoDepartamento(advertirSiFalta = true) {
    const tb = document.getElementById('consolidadoDeptoBody');
    const tf = document.getElementById('consolidadoDeptoFoot');
    if (!tb || !esSeccionVisible('consolidado-depto')) return;

    const advertir = advertirSiFalta !== false;
    const rango = obtenerRangoFechasDepto(advertir);
    if (!rango.valido) {
        tb.innerHTML =
            '<tr><td colspan="5" style="text-align:center">Seleccione un rango de fechas válido</td></tr>';
        if (tf) tf.innerHTML = '';
        document.getElementById('resDeptosCount').textContent = '0';
        document.getElementById('resProductosCount').textContent = '0';
        document.getElementById('resTotalUnidades').textContent = '0';
        return;
    }
    const { inicio, fin } = rango;
    const depto = document.getElementById('consDeptoFiltro').value;
    const producto = document.getElementById('consDeptoProducto').value;
    const salidasBase = filtrarSalidasDepartamento({ inicio, fin, depto });

    if (salidasBase.length === 0) {
        tb.innerHTML = '<tr><td colspan="5" style="text-align:center">No hay asignaciones</td></tr>';
        if (tf) tf.innerHTML = '';
        document.getElementById('resDeptosCount').textContent = '0';
        document.getElementById('resProductosCount').textContent = '0';
        document.getElementById('resTotalUnidades').textContent = '0';
        return;
    }

    const salidas = filtrarSalidasDepartamento({ inicio, fin, depto, producto });
    const lista = agruparSalidasPorDepartamento(salidas).sort((a, b) => a.producto.localeCompare(b.producto));
    if (lista.length === 0) {
        tb.innerHTML = '<tr><td colspan="5" style="text-align:center">No hay datos</td></tr>';
        if (tf) tf.innerHTML = '';
        document.getElementById('resDeptosCount').textContent = '0';
        document.getElementById('resProductosCount').textContent = '0';
        document.getElementById('resTotalUnidades').textContent = '0';
        return;
    }

    tb.innerHTML = '';
    let totalGeneral = 0;
    lista.forEach((item) => {
        const total = item.totalUnidades;
        totalGeneral += total;
        const equivalencia = obtenerEquivalenciaItemDepartamento(item);

        const row = tb.insertRow();
        row.innerHTML = `
            <td><strong>${escapeHtml(item.producto)}</strong></td>
            <td>${escapeHtml(item.codigo)}</td>
            <td>${escapeHtml(item.departamento)}</td>
            <td style="text-align:right;font-weight:bold">${total.toFixed(2)}</td>
            <td>${escapeHtml(equivalencia)}</td>
        `;
    });

    document.getElementById('resDeptosCount').textContent = new Set(lista.map((i) => i.departamento)).size;
    document.getElementById('resProductosCount').textContent = new Set(lista.map((i) => i.claveProducto)).size;
    document.getElementById('resTotalUnidades').textContent = totalGeneral.toFixed(2);
    if (tf) {
        tf.innerHTML = `<tr style="background-color:#e8f4fd;font-weight:bold"><td colspan="3" style="text-align:right">TOTAL GENERAL:</td><td style="text-align:right;font-size:1.1rem">${totalGeneral.toFixed(2)}</td><td>unidades</td></tr>`;
    }
}

/** Exporta a Excel el consolidado por departamento. */
function exportarDeptoConsolidadoExcel() {
    const rango = obtenerRangoFechasDepto(true);
    if (!rango.valido) return;
    const { inicio, fin } = rango;
    const depto = document.getElementById('consDeptoFiltro').value;
    const producto = document.getElementById('consDeptoProducto').value;
    const salidas = filtrarSalidasDepartamento({ inicio, fin, depto, producto });
    const data = agruparSalidasPorDepartamento(salidas).map((item) => ({
        Producto: item.producto,
        Codigo: item.codigo,
        Departamento: item.departamento,
        Total_Unidades: item.totalUnidades,
        Equivalencia: obtenerEquivalenciaItemDepartamento(item)
    }));

    if (data.length === 0) {
        mostrarMensaje('No hay datos', 'warning');
        return;
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Consolidado por Depto');

    let nombre = `consolidado-departamento`;
    const periodo = document.getElementById('consDeptoPeriodo').value;
    if (periodo === 'mes') nombre += `-${new Date().toLocaleString('es-ES', { month: 'long', year: 'numeric' })}`;
    else if (periodo === 'rango')
        nombre += `-${document.getElementById('consDeptoFechaInicio').value}_a_${document.getElementById('consDeptoFechaFin').value}`;

    XLSX.writeFile(wb, `${nombre}.xlsx`);
    mostrarMensaje('Exportado a Excel', 'success');
}

/** Exporta a PDF el consolidado por departamento. */
function exportarDeptoConsolidadoPDF() {
    const rango = obtenerRangoFechasDepto(true);
    if (!rango.valido) return;

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');
    doc.setFontSize(16);
    doc.text('Consolidado de Consumo por Departamento', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, 23);

    const periodo = document.getElementById('consDeptoPeriodo').value;
    let textoPeriodo = 'Período: ';
    switch (periodo) {
        case 'mes':
            textoPeriodo += `Mes actual (${new Date().toLocaleString('es-ES', { month: 'long', year: 'numeric' })})`;
            break;
        case 'mesAnterior':
            textoPeriodo += 'Mes anterior';
            break;
        case 'quincena1':
            textoPeriodo += 'Primera quincena';
            break;
        case 'quincena2':
            textoPeriodo += 'Segunda quincena';
            break;
        case 'rango':
            textoPeriodo += `${document.getElementById('consDeptoFechaInicio').value} al ${document.getElementById('consDeptoFechaFin').value}`;
            break;
        default:
            textoPeriodo += 'Todo el historial';
    }

    const depto = document.getElementById('consDeptoFiltro').value;
    if (depto) textoPeriodo += ` | Depto: ${depto}`;
    const producto = document.getElementById('consDeptoProducto').value;
    if (producto) textoPeriodo += ` | Producto: "${producto}"`;
    doc.text(textoPeriodo, 14, 31);

    const { inicio, fin } = rango;
    const salidas = filtrarSalidasDepartamento({ inicio, fin, depto, producto });
    const lista = agruparSalidasPorDepartamento(salidas);

    const td = lista.map((item) => [
        item.producto,
        item.codigo,
        item.departamento,
        item.totalUnidades.toFixed(2),
        obtenerEquivalenciaItemDepartamento(item)
    ]);
    const totalGeneral = lista.reduce((total, item) => total + item.totalUnidades, 0);

    if (td.length === 0) {
        doc.text('No hay datos', 14, 45);
    } else {
        doc.autoTable({
            head: [['Producto', 'Código', 'Departamento', 'Total Unidades', 'Equivalencia']],
            body: td,
            startY: 40,
            headStyles: { fillColor: [52, 152, 219] },
            foot: [
                [
                    { content: 'TOTAL GENERAL', colSpan: 3, styles: { fontStyle: 'bold' } },
                    { content: totalGeneral.toFixed(2), styles: { fontStyle: 'bold' } },
                    { content: 'unidades', styles: { fontStyle: 'bold' } }
                ]
            ]
        });
    }

    let nombre = `consolidado-departamento`;
    if (periodo === 'mes') nombre += `-${fechaHoyLocal().slice(0, 7)}`;
    else if (periodo === 'rango')
        nombre += `-${document.getElementById('consDeptoFechaInicio').value}_a_${document.getElementById('consDeptoFechaFin').value}`;

    doc.save(`${nombre}.pdf`);
    mostrarMensaje('Exportado a PDF', 'success');
}

// ============================================================================
// 12. REORDEN AUTOMÁTICO
// ============================================================================

/**
 * Calcula los productos que requieren reorden según el consumo del período, el stock actual y el filtro de categoría.
 * Un producto agotado (stock 0) se considera crítico aunque no tenga consumo en el período.
 * La cantidad sugerida sigue la regla documentada en REGLA_REORDEN: 2 × mínimo − stock,
 * con un recargo del 20 % cuando el consumo diario supera 5 unidades.
 * @returns {{lista: object[], criticos: number, altos: number, totalUnidades: number, diasAnalisis: number, categoriaFiltro: string}}
 */
function calcularDatosReorden() {
    const diasAnalisis = parseInt(document.getElementById('reordenDiasAnalisis').value, 10) || 30;
    const categoriaFiltro = document.getElementById('reordenCategoria')?.value || '';

    const fechaLimite = new Date();
    fechaLimite.setDate(fechaLimite.getDate() - diasAnalisis);

    const consumoPorClave = {};
    movimientos
        .filter((m) => m.tipo === 'salida')
        .forEach((m) => {
            const fecha = parseFechaLocalSegura(m.fechaHora);
            if (fecha && fecha >= fechaLimite) {
                const clave = obtenerClaveProductoMovimiento(m);
                if (clave) {
                    consumoPorClave[clave] = (consumoPorClave[clave] || 0) + (parseFloat(m.cantidad) || 0);
                }
            }
        });

    const lista = [];
    let criticos = 0;
    let altos = 0;
    let totalUnidades = 0;

    productos.filter(esProductoActivo).forEach((p) => {
        if (categoriaFiltro && p.categoria !== categoriaFiltro) return;

        const unidadesTotales = calcularUnidadesTotales(p);
        const stockMinimoUnidades = obtenerStockMinimoUnidades(p);
        const agotado = unidadesTotales <= 0.001;
        if (unidadesTotales >= stockMinimoUnidades && !agotado) return;

        const consumoTotal = consumoPorClave[obtenerClaveProducto(p)] || 0;
        const consumoDiario = diasAnalisis > 0 ? consumoTotal / diasAnalisis : 0;
        let diasHastaAgotar = Infinity;
        let prioridad = 'baja';
        let clasePrioridad = 'priority-low';

        if (agotado) {
            diasHastaAgotar = 0;
            prioridad = 'critica';
            clasePrioridad = 'priority-critical';
            criticos++;
        } else if (consumoDiario > 0) {
            diasHastaAgotar = unidadesTotales / consumoDiario;
            if (diasHastaAgotar <= 3) {
                prioridad = 'critica';
                clasePrioridad = 'priority-critical';
                criticos++;
            } else if (diasHastaAgotar <= 7) {
                prioridad = 'alta';
                clasePrioridad = 'priority-high';
                altos++;
            } else if (diasHastaAgotar <= 15) {
                prioridad = 'media';
                clasePrioridad = 'priority-medium';
            }
        }

        let cantidadSugerida =
            stockMinimoUnidades * REGLA_REORDEN.multiplicadorStockMinimo - unidadesTotales;
        if (consumoDiario > REGLA_REORDEN.consumoAltoDiario) {
            cantidadSugerida *= 1 + REGLA_REORDEN.recargoConsumoAlto;
        }
        cantidadSugerida = Math.max(1, Math.ceil(cantidadSugerida));
        const cantidadEnUnidad = calcularStockDesdeUnidades(p, cantidadSugerida);

        totalUnidades += cantidadSugerida;
        lista.push({
            ...p,
            ut: unidadesTotales,
            smu: stockMinimoUnidades,
            cd: consumoDiario,
            dh: diasHastaAgotar,
            pri: prioridad,
            cpri: clasePrioridad,
            cs: cantidadEnUnidad,
            csu: cantidadSugerida
        });
    });

    const ordenPrioridad = { critica: 0, alta: 1, media: 2, baja: 3 };
    lista.sort((a, b) => ordenPrioridad[a.pri] - ordenPrioridad[b.pri]);

    return { lista, criticos, altos, totalUnidades, diasAnalisis, categoriaFiltro };
}

/** Calcula prioridades de reorden según el consumo reciente y el stock actual, y dibuja la tabla. */
function actualizarReorden() {
    if (!esSeccionVisible('reorden')) return;
    const { lista: productosReorden, criticos, altos, totalUnidades } = calcularDatosReorden();

    document.getElementById('reordenCriticalCount').textContent = criticos;
    document.getElementById('reordenHighCount').textContent = altos;
    document.getElementById('reordenTotalUnidades').textContent = totalUnidades.toFixed(0);

    const tbody = document.getElementById('reordenTableBody');
    if (productosReorden.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="8" style="text-align:center;">No hay productos que requieran reorden</td></tr>';
        return;
    }

    tbody.innerHTML = '';
    productosReorden.forEach((p) => {
        const diasTexto = p.dh === Infinity ? '------' : `${p.dh.toFixed(1)} días`;
        const claseDias =
            p.dh <= 3 ? 'days-critical' : p.dh <= 7 ? 'days-high' : p.dh <= 15 ? 'days-medium' : 'days-low';
        const categoriaTexto = CATEGORIAS_TEXTO[p.categoria] || p.categoria;
        const prioridadTexto = PRIORIDADES_REORDEN_TEXTO[p.pri] || p.pri;

        const row = tbody.insertRow();
        row.innerHTML = `
            <td><strong>${escapeHtml(p.nombre)}</strong><br><small>${escapeHtml(p.codigo)}</small></td>
            <td>${escapeHtml(categoriaTexto)}</td>
            <td>${escapeHtml(formatearStockMostrado(p))} ${escapeHtml(p.unidad)}<br><small>${p.ut.toFixed(2)} und</small></td>
            <td>${escapeHtml(p.stockMinimo)} ${escapeHtml(p.unidad)}</td>
            <td>${p.cd.toFixed(2)} und/día</td>
            <td><span class="days-badge ${claseDias}">${escapeHtml(diasTexto)}</span></td>
            <td><span class="suggested-qty">${p.cs.toFixed(2)} ${escapeHtml(p.unidad)}</span><br><small>(${p.csu.toFixed(0)} und)</small></td>
            <td class="${p.cpri}"><strong>${escapeHtml(prioridadTexto)}</strong></td>
        `;
    });
}

/** Exporta a PDF el mismo listado de reorden que muestra la tabla (con filtro de categoría, prioridad y cantidades). */
function exportarReordenPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape');
    const { lista, diasAnalisis, categoriaFiltro } = calcularDatosReorden();

    doc.setFontSize(16);
    doc.text('Reporte de Reorden Automático', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado: ${new Date().toLocaleString('es-ES')}`, 14, 23);
    let subtitulo = `Análisis basado en últimos ${diasAnalisis} días de consumo`;
    if (categoriaFiltro) subtitulo += ` | Categoría: ${CATEGORIAS_TEXTO[categoriaFiltro] || categoriaFiltro}`;
    subtitulo += ` | Regla: ${REGLA_REORDEN.multiplicadorStockMinimo} × mínimo − stock (+${
        REGLA_REORDEN.recargoConsumoAlto * 100
    }% si consumo > ${REGLA_REORDEN.consumoAltoDiario}/día)`;
    doc.text(subtitulo, 14, 31);

    const td = lista.map((p) => [
        `${p.nombre} (${p.codigo})`,
        CATEGORIAS_TEXTO[p.categoria] || p.categoria,
        `${formatearStockMostrado(p)} ${p.unidad}`,
        `${p.stockMinimo} ${p.unidad}`,
        `${p.cd.toFixed(2)} und/día`,
        p.dh === Infinity ? '------' : `${p.dh.toFixed(1)} días`,
        `${p.cs.toFixed(2)} ${p.unidad} (${p.csu} und)`,
        PRIORIDADES_REORDEN_TEXTO[p.pri] || p.pri
    ]);

    if (td.length === 0) {
        doc.text('No hay productos que requieran reorden', 14, 45);
    } else {
        doc.autoTable({
            head: [
                [
                    'Producto',
                    'Categoría',
                    'Stock Actual',
                    'Stock Mínimo',
                    'Consumo Diario',
                    'Días hasta agotarse',
                    'Cantidad Sugerida',
                    'Prioridad'
                ]
            ],
            body: td,
            startY: 38,
            headStyles: { fillColor: [52, 152, 219] },
            styles: { fontSize: 8 }
        });
    }
    doc.save(`reorden-automatico-${fechaHoyLocal()}.pdf`);
    mostrarMensaje('Reporte exportado a PDF', 'success');
}

/** Exporta a Excel el mismo listado de reorden que muestra la tabla. */
function exportarReordenExcel() {
    const { lista, diasAnalisis, categoriaFiltro } = calcularDatosReorden();
    if (lista.length === 0) {
        mostrarMensaje('No hay productos que requieran reorden para exportar', 'warning');
        return;
    }

    const data = lista.map((p) => ({
        Producto: p.nombre,
        Codigo: p.codigo || '',
        Categoria: CATEGORIAS_TEXTO[p.categoria] || p.categoria,
        Stock_Actual: `${formatearStockMostrado(p)} ${p.unidad}`,
        Unidades_Totales: p.ut.toFixed(2),
        Stock_Minimo: `${p.stockMinimo} ${p.unidad}`,
        Consumo_Diario: p.cd.toFixed(2),
        Dias_Hasta_Agotarse: p.dh === Infinity ? '------' : p.dh.toFixed(1),
        Cantidad_Sugerida_Unidad: `${p.cs.toFixed(2)} ${p.unidad}`,
        Cantidad_Sugerida_Unidades: p.csu,
        Prioridad: PRIORIDADES_REORDEN_TEXTO[p.pri] || p.pri,
        Dias_Analizados: diasAnalisis,
        Categoria_Filtro: categoriaFiltro ? CATEGORIAS_TEXTO[categoriaFiltro] || categoriaFiltro : 'Todas'
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Reorden');
    XLSX.writeFile(wb, `reorden-automatico-${fechaHoyLocal()}.xlsx`);
    mostrarMensaje(`Exportados ${lista.length} productos a Excel`, 'success');
}

// ============================================================================
// 13. SUGERENCIAS DE PRODUCTOS
// ============================================================================

/** Filtra productos por nombre o código para las cajas de sugerencias; puede limitarse a productos activos. */
function filtrarProductosSugerencia(texto, soloActivos = false) {
    const termino = String(texto || '')
        .trim()
        .toLowerCase();
    let lista = soloActivos ? productos.filter(esProductoActivo) : productos.slice();

    if (termino) {
        lista = lista.filter((p) => productoCoincideBusqueda(p, termino));
    }

    return lista.sort((a, b) => a.nombre.localeCompare(b.nombre)).slice(0, MAX_SUGERENCIAS_PRODUCTOS);
}

/** Crea un elemento de sugerencia con icono, nombre y código, y ejecuta el callback al seleccionarlo con el ratón. */
function crearItemSugerencia(producto, alSeleccionar) {
    const item = document.createElement('div');
    item.className = 'suggestion-item';

    const icono = document.createElement('i');
    icono.className = 'fas fa-box';
    item.appendChild(icono);
    item.appendChild(document.createTextNode(` ${producto.nombre} `));

    const codigo = document.createElement('small');
    codigo.style.color = '#666';
    codigo.textContent = `(${producto.codigo})`;
    item.appendChild(codigo);

    item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        alSeleccionar(producto);
    });

    return item;
}

/** Oculta una caja de sugerencias del formulario de producto/reposición. */
function ocultarSugerenciasNuevoProducto(suggestionsBoxId) {
    const suggestionsBox = document.getElementById(suggestionsBoxId);
    if (suggestionsBox) suggestionsBox.style.display = 'none';
}

/** Carga los datos de un producto activo en el formulario y activa el modo Reponer Stock. */
function seleccionarProductoDesdeSugerencia(productoId) {
    const p = buscarProductoPorId(productoId);
    if (!p) return;
    if (!esProductoActivo(p)) {
        mostrarMensaje(
            `El producto "${p.nombre}" está desactivado. Reactívelo desde Inventario para reponerlo.`,
            'warning'
        );
        ocultarSugerenciasNuevoProducto('codigoProductoSuggestions');
        ocultarSugerenciasNuevoProducto('nombreProductoSuggestions');
        return;
    }

    document.getElementById('codigoProducto').value = p.codigo;
    document.getElementById('nombreProducto').value = p.nombre;
    document.getElementById('categoriaProducto').value = p.categoria;
    document.getElementById('unidadProducto').value = p.unidad;
    document.getElementById('unidadesPorMedida').value = p.unidadesPorMedida || 1;
    document.getElementById('stockMinimo').value = p.stockMinimo;
    document.getElementById('descripcionProducto').value = `Reposición de stock para ${p.nombre}`;
    if (p.unidad === 'BULTO') {
        document.getElementById('unidadesPorBulto').value = p.unidadesPorBulto || 1;
    }

    manejarCambioUnidad();
    document.getElementById('saveProductBtn').style.display = 'none';
    document.getElementById('repositionBtn').style.display = 'block';

    ocultarSugerenciasNuevoProducto('codigoProductoSuggestions');
    ocultarSugerenciasNuevoProducto('nombreProductoSuggestions');
}

/** Muestra sugerencias de productos activos por nombre o código en el formulario de producto/reposición. */
function mostrarSugerenciasNuevoProducto(inputElement, suggestionsBoxId) {
    const suggestionsBox = document.getElementById(suggestionsBoxId);
    if (!suggestionsBox) return;

    const productosFiltrados = filtrarProductosSugerencia(inputElement.value, true);
    if (productosFiltrados.length === 0) {
        suggestionsBox.style.display = 'none';
        return;
    }

    suggestionsBox.innerHTML = '';
    productosFiltrados.forEach((p) => {
        suggestionsBox.appendChild(
            crearItemSugerencia(p, (producto) =>
                seleccionarProductoDesdeSugerencia(obtenerIdentificadorProducto(producto))
            )
        );
    });

    suggestionsBox.style.display = 'block';
}

/** Muestra sugerencias de todos los productos en filtros de producto; al elegir solo se rellena el campo. */
function mostrarSugerenciasFiltroProducto(inputElement, suggestionsBoxId) {
    const suggestionsBox = document.getElementById(suggestionsBoxId);
    if (!suggestionsBox) return;

    const productosFiltrados = filtrarProductosSugerencia(inputElement.value);
    if (productosFiltrados.length === 0) {
        suggestionsBox.style.display = 'none';
        return;
    }

    suggestionsBox.innerHTML = '';
    productosFiltrados.forEach((p) => {
        suggestionsBox.appendChild(
            crearItemSugerencia(p, (producto) => {
                inputElement.value = producto.nombre;
                suggestionsBox.style.display = 'none';
            })
        );
    });

    suggestionsBox.style.display = 'block';
}

/** Muestra sugerencias en el filtro de producto de movimientos y aplica el filtro al elegir una. */
function mostrarSugerenciasFiltroMovimiento() {
    const inputElement = document.getElementById('filterMovProductoInput');
    const suggestionsBox = document.getElementById('filterMovProductoSuggestions');
    if (!inputElement || !suggestionsBox) return;

    const productosFiltrados = filtrarProductosSugerencia(inputElement.value);
    if (productosFiltrados.length === 0) {
        suggestionsBox.style.display = 'none';
        return;
    }

    suggestionsBox.innerHTML = '';
    productosFiltrados.forEach((p) => {
        suggestionsBox.appendChild(
            crearItemSugerencia(p, (producto) => {
                document.getElementById('filterMovProducto').value = producto.nombre;
                inputElement.value = producto.nombre;
                suggestionsBox.style.display = 'none';
                actualizarTablaMovimientos();
            })
        );
    });

    suggestionsBox.style.display = 'block';
}

/** Muestra sugerencias de productos activos en el formulario de asignación con su stock y equivalencia. */
function mostrarSugerenciasAsignacion() {
    const inputElement = document.getElementById('productoAsignarInput');
    const suggestionsBox = document.getElementById('productoAsignarSuggestions');
    if (!inputElement || !suggestionsBox) return;

    const productosFiltrados = filtrarProductosSugerencia(inputElement.value, true);
    if (productosFiltrados.length === 0) {
        suggestionsBox.style.display = 'none';
        return;
    }

    suggestionsBox.innerHTML = '';
    productosFiltrados.forEach((p) => {
        const ut = calcularUnidadesTotales(p);
        const item = document.createElement('div');
        item.className = 'suggestion-item';
        if (ut <= 0) item.style.color = '#999';

        const icono = document.createElement('i');
        icono.className = 'fas fa-box';
        item.appendChild(icono);
        item.appendChild(document.createTextNode(` ${p.nombre} `));

        const info = document.createElement('small');
        info.style.color = ut <= 0 ? '#aaa' : '#666';
        info.textContent = `(${p.codigo}) - ${obtenerEquivalencia(p, ut)}`;
        item.appendChild(info);

        item.addEventListener('mousedown', (e) => {
            e.preventDefault();
            document.getElementById('productoAsignar').value = obtenerIdentificadorProducto(p);
            inputElement.value = p.nombre;
            suggestionsBox.style.display = 'none';
            actualizarStockDisponibleAsignacion(p);
            calcularEquivalenciaAsignacion();
        });

        suggestionsBox.appendChild(item);
    });

    suggestionsBox.style.display = 'block';
}

/** Muestra sugerencias para el buscador del inventario y actualiza la tabla al elegir una. */
function mostrarSugerencias(inputElement, suggestionsBoxId, productosLista) {
    const texto = inputElement.value;
    const suggestionsBox = document.getElementById(suggestionsBoxId);
    if (!suggestionsBox) return;

    let productosFiltrados = (Array.isArray(productosLista) ? productosLista : productos).slice();

    if (texto && texto.trim() !== '') {
        productosFiltrados = productosFiltrados.filter((p) => productoCoincideBusqueda(p, texto));
    }
    productosFiltrados.sort((a, b) => a.nombre.localeCompare(b.nombre));
    productosFiltrados = productosFiltrados.slice(0, MAX_SUGERENCIAS_PRODUCTOS);

    if (productosFiltrados.length === 0) {
        suggestionsBox.style.display = 'none';
        return;
    }

    suggestionsBox.innerHTML = '';
    productosFiltrados.forEach((p) => {
        const item = document.createElement('div');
        item.className = 'suggestion-item';
        item.innerHTML = `<i class="fas fa-box"></i> ${escapeHtml(p.nombre)} <small style="color:#666;">(${escapeHtml(p.codigo)})</small>`;
        item.onclick = () => {
            inputElement.value = p.nombre;
            suggestionsBox.style.display = 'none';
            actualizarTablaInventario();
        };
        suggestionsBox.appendChild(item);
    });
    suggestionsBox.style.display = 'block';
}

// ============================================================================
// 14. INICIALIZACIÓN, EVENTOS Y ARRANQUE
// ============================================================================

/** Rellena filtros y selectores y dibuja las secciones iniciales de la interfaz. */
function inicializarSistema() {
    renderizarCatalogosEstaticos();
    cargarProductosAsignacion();
    cargarDepartamentosFiltros();
    cargarDepartamentosEnSelectDepto();
    cargarProductosEnFiltroMovimiento();
    cargarFiltrosSolicitudes();
    mostrarSeccion('dashboard');
    actualizarTablaInventario();
    actualizarTablaMovimientos();
    actualizarEstadisticas();
    actualizarDashboard();
    actualizarSolicitudes();
    actualizarReorden();
}

/** Asocia todos los eventos de la interfaz (clics, cambios, envíos de formularios y campos de búsqueda). */
function configurarEventos() {
    document.querySelectorAll('.menu-btn').forEach((b) =>
        b.addEventListener('click', function () {
            mostrarSeccion(this.dataset.section);
        })
    );
    document.getElementById('nuevoProductoForm').addEventListener('submit', guardarProducto);
    document.getElementById('resetProductBtn')?.addEventListener('click', (e) => {
        e.preventDefault();
        restablecerFormularioProducto();
    });
    document.getElementById('repositionBtn').addEventListener('click', (e) => {
        e.preventDefault();
        guardarReposicion();
    });
    document.getElementById('asignacionForm').addEventListener('submit', registrarAsignacion);
    const prodAsignarInput = document.getElementById('productoAsignarInput');
    prodAsignarInput?.addEventListener('input', function () {
        // Si el usuario escribe manualmente, la selección anterior deja de ser válida.
        limpiarSeleccionProductoAsignacion();
        mostrarSugerenciasAsignacion();
    });
    prodAsignarInput?.addEventListener('focus', mostrarSugerenciasAsignacion);
    prodAsignarInput?.addEventListener('blur', function () {
        setTimeout(() => {
            const sb = document.getElementById('productoAsignarSuggestions');
            if (sb) sb.style.display = 'none';
        }, 200);
    });

    document.getElementById('asignacionForm')?.addEventListener('reset', limpiarSeleccionProductoAsignacion);
    document.getElementById('cantidadAsignarUnidades')?.addEventListener('input', calcularEquivalenciaAsignacion);
    document.getElementById('codigoProducto')?.addEventListener('blur', verificarCodigoExistente);
    document.getElementById('usuarioAsignar')?.addEventListener('input', function () {
        this.value = this.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, '');
    });

    // Sugerencias de productos al escribir en Código o Nombre (módulo Nuevo Producto / Reponer).
    const codigoProductoInput = document.getElementById('codigoProducto');
    const nombreProductoInput = document.getElementById('nombreProducto');

    codigoProductoInput?.addEventListener('input', function () {
        mostrarSugerenciasNuevoProducto(codigoProductoInput, 'codigoProductoSuggestions');
        ocultarSugerenciasNuevoProducto('nombreProductoSuggestions');
    });
    codigoProductoInput?.addEventListener('focus', function () {
        mostrarSugerenciasNuevoProducto(codigoProductoInput, 'codigoProductoSuggestions');
        ocultarSugerenciasNuevoProducto('nombreProductoSuggestions');
    });
    codigoProductoInput?.addEventListener('blur', function () {
        setTimeout(() => ocultarSugerenciasNuevoProducto('codigoProductoSuggestions'), 200);
    });

    nombreProductoInput?.addEventListener('input', function () {
        mostrarSugerenciasNuevoProducto(nombreProductoInput, 'nombreProductoSuggestions');
        ocultarSugerenciasNuevoProducto('codigoProductoSuggestions');
    });
    nombreProductoInput?.addEventListener('focus', function () {
        mostrarSugerenciasNuevoProducto(nombreProductoInput, 'nombreProductoSuggestions');
        ocultarSugerenciasNuevoProducto('codigoProductoSuggestions');
    });
    nombreProductoInput?.addEventListener('blur', function () {
        setTimeout(() => ocultarSugerenciasNuevoProducto('nombreProductoSuggestions'), 200);
    });

    // Sugerencias de productos en los filtros de Producto (Solicitudes y Consolidado por Departamento).
    const solicitudesProductoInput = document.getElementById('solicitudesProductoFilter');
    const consDeptoProductoInput = document.getElementById('consDeptoProducto');

    solicitudesProductoInput?.addEventListener('input', function () {
        mostrarSugerenciasFiltroProducto(solicitudesProductoInput, 'solicitudesProductoSuggestions');
    });
    solicitudesProductoInput?.addEventListener('focus', function () {
        mostrarSugerenciasFiltroProducto(solicitudesProductoInput, 'solicitudesProductoSuggestions');
    });
    solicitudesProductoInput?.addEventListener('blur', function () {
        setTimeout(() => ocultarSugerenciasNuevoProducto('solicitudesProductoSuggestions'), 200);
    });

    consDeptoProductoInput?.addEventListener('input', function () {
        mostrarSugerenciasFiltroProducto(consDeptoProductoInput, 'consDeptoProductoSuggestions');
    });
    consDeptoProductoInput?.addEventListener('focus', function () {
        mostrarSugerenciasFiltroProducto(consDeptoProductoInput, 'consDeptoProductoSuggestions');
    });
    consDeptoProductoInput?.addEventListener('blur', function () {
        setTimeout(() => ocultarSugerenciasNuevoProducto('consDeptoProductoSuggestions'), 200);
    });

    // Sugerencias de productos en el filtro de Producto de Consolidado de Salidas.
    const consProductoInput = document.getElementById('consProducto');

    consProductoInput?.addEventListener('input', function () {
        mostrarSugerenciasFiltroProducto(consProductoInput, 'consProductoSuggestions');
    });
    consProductoInput?.addEventListener('focus', function () {
        mostrarSugerenciasFiltroProducto(consProductoInput, 'consProductoSuggestions');
    });
    consProductoInput?.addEventListener('blur', function () {
        setTimeout(() => ocultarSugerenciasNuevoProducto('consProductoSuggestions'), 200);
    });

    document.getElementById('unidadProducto')?.addEventListener('change', manejarCambioUnidad);
    document.getElementById('clearFilters').addEventListener('click', limpiarFiltrosInventario);
    document.getElementById('clearMovFilters').addEventListener('click', limpiarFiltrosMovimientos);
    document.getElementById('exportMovimientosExcel')?.addEventListener('click', exportarMovimientosExcel);
    document.getElementById('exportMovimientosPdf')?.addEventListener('click', exportarMovimientosPDF);
    document.getElementById('limpiarFiltrosSolicitudes')?.addEventListener('click', limpiarFiltrosSolicitudes);
    document.getElementById('aplicarFiltrosSolicitudes')?.addEventListener('click', actualizarSolicitudes);
    document.getElementById('exportSolicitudesExcel')?.addEventListener('click', exportarSolicitudesExcel);
    document.getElementById('exportSolicitudesPDF')?.addEventListener('click', exportarSolicitudesPDF);
    document
        .getElementById('exportSolicitudesPDFPorDepto')
        ?.addEventListener('click', exportarSolicitudesPDFPorDeptoMes);
    document.getElementById('cargarDatosDemo')?.addEventListener('click', cargarDatosDemoSolicitudes);

    const si = document.getElementById('searchProduct');
    if (si) {
        si.addEventListener('input', function () {
            programarBusquedaInventario();
        });
        si.addEventListener('focus', function () {
            mostrarSugerencias(si, 'productSuggestions', productos);
        });
        si.addEventListener('blur', function () {
            setTimeout(() => {
                const sb = document.getElementById('productSuggestions');
                if (sb) sb.style.display = 'none';
            }, 200);
        });
    }
    document.getElementById('filterCategory').addEventListener('change', actualizarTablaInventario);
    document.getElementById('filterStock').addEventListener('change', actualizarTablaInventario);
    document.getElementById('filterActivo')?.addEventListener('change', actualizarTablaInventario);
    document.getElementById('filterMovimiento').addEventListener('change', actualizarTablaMovimientos);
    document.getElementById('filterMovCategoria').addEventListener('change', actualizarTablaMovimientos);
    document.getElementById('filterMovDept').addEventListener('change', actualizarTablaMovimientos);
    const filterMovProdInput = document.getElementById('filterMovProductoInput');
    filterMovProdInput?.addEventListener('input', function () {
        // Mientras se escribe, solo cuenta el producto elegido de las sugerencias.
        document.getElementById('filterMovProducto').value = '';
        mostrarSugerenciasFiltroMovimiento();
        actualizarTablaMovimientos();
    });
    filterMovProdInput?.addEventListener('focus', mostrarSugerenciasFiltroMovimiento);
    filterMovProdInput?.addEventListener('blur', function () {
        setTimeout(() => {
            const sb = document.getElementById('filterMovProductoSuggestions');
            if (sb) sb.style.display = 'none';
        }, 200);
    });
    document.getElementById('filterMovFechaInicio').addEventListener('change', actualizarTablaMovimientos);
    document.getElementById('filterMovFechaFin').addEventListener('change', actualizarTablaMovimientos);
    document.getElementById('exportPdf').addEventListener('click', exportarPDF);
    document.getElementById('exportExcel').addEventListener('click', exportarExcel);
    document.getElementById('syncData').addEventListener('click', syncData);
    document.querySelectorAll('.close-modal').forEach((b) => b.addEventListener('click', cerrarModal));
    document.getElementById('confirmDelete').addEventListener('click', desactivarProducto);
    document.getElementById('cancelDelete').addEventListener('click', cerrarModal);
    document.getElementById('confirmMovDelete').addEventListener('click', eliminarMovimiento);
    document.getElementById('cancelMovDelete').addEventListener('click', cerrarModal);
    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) cerrarModal();
    });
    document.getElementById('consPeriodo').addEventListener('change', function () {
        const rg1 = document.getElementById('consFechaInicioGroup');
        const rg2 = document.getElementById('consFechaFinGroup');
        if (this.value === 'rango') {
            rg1.style.display = 'block';
            rg2.style.display = 'block';
        } else {
            rg1.style.display = 'none';
            rg2.style.display = 'none';
        }
    });
    document.getElementById('aplicarFiltrosCons')?.addEventListener('click', cargarConsolidado);
    document.getElementById('exportConsolidadoPdf')?.addEventListener('click', exportarConsolidadoPDF);
    document.getElementById('consDeptoPeriodo').addEventListener('change', function () {
        const sr = this.value === 'rango';
        document.getElementById('consDeptoFechaInicioGroup').style.display = sr ? 'block' : 'none';
        document.getElementById('consDeptoFechaFinGroup').style.display = sr ? 'block' : 'none';
    });
    document.getElementById('aplicarFiltrosDepto')?.addEventListener('click', actualizarConsolidadoDepartamento);
    document.getElementById('exportDeptoConsolidadoExcel')?.addEventListener('click', exportarDeptoConsolidadoExcel);
    document.getElementById('exportDeptoConsolidadoPdf')?.addEventListener('click', exportarDeptoConsolidadoPDF);
    document.getElementById('actualizarReorden')?.addEventListener('click', actualizarReorden);
    document.getElementById('exportReordenPdf')?.addEventListener('click', exportarReordenPDF);
    document.getElementById('exportReordenExcel')?.addEventListener('click', exportarReordenExcel);
    document.getElementById('reordenDiasAnalisis')?.addEventListener('change', actualizarReorden);
    document.getElementById('reordenCategoria')?.addEventListener('change', actualizarReorden);
    document.addEventListener('keydown', manejarTecladoModales);
}

// Arranque de la aplicación cuando el DOM está listo.
document.addEventListener('DOMContentLoaded', () => {
    configurarMenuMovil();
    initializeFirebase();
    actualizarFechaHora();
    setInterval(actualizarFechaHora, 1000);
    configurarEventos();
    renderizarCatalogosEstaticos();
    establecerFechaAsignacionActual();
    document.getElementById('lastUpdate').textContent = new Date().toLocaleDateString();
    manejarCambioUnidad();
});
