import { createThirdwebClient } from "thirdweb";
import { sepolia } from "thirdweb/chains";
import { inAppWallet, preAuthenticate } from "thirdweb/wallets/in-app";
import { ethers6Adapter } from "thirdweb/adapters/ethers6";
import { ethers } from "ethers";
import abiFactory from "./abi/FuentePagoFactoryAbierta.json";
import abiObligacion from "./abi/FuentePagoDemo.json";

const CLIENT_ID = import.meta.env.VITE_THIRDWEB_CLIENT_ID;
const FACTORY = import.meta.env.VITE_FACTORY_ADDRESS;
const RPC_URL = import.meta.env.VITE_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const EXPLORER = "https://sepolia.etherscan.io";

const client = createThirdwebClient({ clientId: CLIENT_ID });
// EIP-7702 con gas patrocinado: la direccion del usuario sigue siendo su msg.sender
// (y por tanto el administrador de su obligacion) y no necesita ETH.
const wallet = inAppWallet({ executionMode: { mode: "EIP7702", sponsorGas: true } });
const proveedorLectura = new ethers.JsonRpcProvider(RPC_URL, ethers.Network.from(11155111), {
  staticNetwork: true,
  batchMaxCount: 1,
});

const $ = (id) => document.getElementById(id);
const interfazObligacion = new ethers.Interface(abiObligacion);

let signer, cuenta, factory, factoryLectura, obligacion, obligacionLectura;
let creada = false;
let cerrada = false;
let enCurso = false;

// ---------- Mensajes ----------

let temporizadorMensaje;
function mensaje(texto, tipo = "info", hash) {
  const el = $("mensaje-global");
  el.replaceChildren(document.createTextNode(texto));
  if (hash) {
    const enlace = document.createElement("a");
    enlace.href = `${EXPLORER}/tx/${hash}`;
    enlace.target = "_blank";
    enlace.rel = "noopener";
    enlace.textContent = "Ver transaccion";
    el.append(enlace);
  }
  el.className = tipo;
  el.hidden = false;
  clearTimeout(temporizadorMensaje);
  if (tipo !== "info") {
    temporizadorMensaje = setTimeout(() => { el.hidden = true; }, tipo === "error" ? 15000 : 9000);
  }
}

const ERRORES = {
  NoAutorizado: "Esta cuenta no es la administradora de la obligacion.",
  ObligacionYaExiste: "La obligacion ya fue inicializada.",
  ObligacionInexistente: "Primero inicializa la obligacion (paso 1).",
  ObligacionCerradaError: "La obligacion ya esta cerrada y no admite mas operaciones.",
  ObligacionBloqueadaError: "La obligacion esta bloqueada. Desbloqueala para continuar.",
  ValorInvalido: "El valor ingresado no es valido (debe ser mayor que cero).",
  ReservaInvalida: "La cobertura de cuota debe ser 100% o mas.",
  CuotaSuperaDeuda: "La cuota no puede ser mayor que la deuda pendiente.",
  SaldoYCuotaDesactualizados: "Actualiza el saldo y la cuota (paso 2) antes de continuar.",
  PagoAutorizadoPendiente: "Ya hay un pago autorizado pendiente. Confirmalo o cancelalo primero.",
  RecaudoDuplicado: "Esa referencia de recaudo ya fue registrada. Usa una distinta.",
  PagoDuplicado: "Esa referencia de pago ya fue registrada. Usa una distinta.",
  SinAutorizacionVigente: "No hay un pago autorizado. Primero evalua y autoriza (paso 4).",
  RecursosInsuficientes: "No hay recursos suficientes para esta operacion.",
  ExcedenteDesactualizado: "El excedente cambio. Refresca el estado e intenta de nuevo.",
  SaldoPendienteExiste: "Aun queda deuda pendiente, no se puede cerrar.",
  PazYSalvoFaltante: "Falta registrar el paz y salvo antes de cerrar.",
  RecursosPorGestionar: "Aun hay recursos o excedentes por gestionar antes de cerrar.",
  SinExcedenteDisponible: "No hay excedente disponible para girar.",
  GiroExcedenteDuplicado: "Esa referencia de giro ya fue registrada.",
  EvidenciaDuplicada: "Esa evidencia ya fue registrada.",
  DireccionInvalida: "Direccion invalida.",
  IdentificadorDuplicado: "Ya existe una obligacion con ese identificador.",
  IdentificadorVacio: "El identificador no puede estar vacio.",
};

function nombreErrorContrato(e) {
  if (e?.revert?.name) return e.revert.name;
  const candidatos = [e?.data, e?.error?.data, e?.info?.error?.data, e?.info?.error?.data?.data];
  const data = candidatos.find((d) => typeof d === "string" && /^0x[0-9a-fA-F]{8}/.test(d))
    || (/0x[0-9a-fA-F]{8}/.exec(e?.message || "") || [])[0];
  if (!data) return undefined;
  for (const iface of [interfazObligacion, factory?.interface]) {
    try {
      const parsed = iface?.parseError(data);
      if (parsed) return parsed.name;
    } catch { /* no es de esta interfaz */ }
  }
  return undefined;
}

function describirError(e) {
  if (e instanceof ValidacionError) return e.message;
  const nombre = nombreErrorContrato(e);
  if (nombre) return ERRORES[nombre] || `El contrato rechazo la operacion (${nombre}).`;
  const texto = `${e?.shortMessage || ""} ${e?.message || ""}`.toLowerCase();
  if (/user rejected|denied|cancel/.test(texto)) return "Cancelaste la operacion.";
  if (/invalid otp|verification code|invalid code|incorrect/.test(texto)) return "El codigo es incorrecto o expiro. Pide uno nuevo.";
  if (/network|fetch|timeout|failed to/.test(texto)) return "Problema de conexion con la red. Revisa tu internet e intenta de nuevo.";
  if (/sponsor|paymaster|allowance|limit/.test(texto)) return "No se pudo patrocinar el gas de la transaccion. Avisa al equipo.";
  return e?.shortMessage || e?.reason || e?.message || "Ocurrio un error inesperado.";
}

class ValidacionError extends Error {}

// ---------- Lectura de campos ----------

function campoTexto(id, etiqueta) {
  const valor = $(id).value.trim();
  if (!valor) throw new ValidacionError(`Completa el campo "${etiqueta}".`);
  return valor;
}

function campoNumero(id, etiqueta, { permitirCero = true } = {}) {
  const valor = $(id).value.trim();
  if (!/^\d+$/.test(valor)) throw new ValidacionError(`El campo "${etiqueta}" debe ser un numero entero.`);
  if (!permitirCero && BigInt(valor) === 0n) throw new ValidacionError(`El campo "${etiqueta}" debe ser mayor que cero.`);
  return valor;
}

// ---------- UI ----------

const formatear = (v) => { try { return v.toString(); } catch { return String(v); } };
const abreviar = (d) => `${d.slice(0, 6)}...${d.slice(-4)}`;
const badge = (si) => `<span class="badge ${si ? "si" : "no"}">${si ? "SI" : "NO"}</span>`;

function actualizarControles() {
  document.querySelectorAll("[data-accion]").forEach((boton) => {
    const esCrear = boton.dataset.accion === "crearObligacion";
    boton.disabled = enCurso || !obligacion || cerrada || (esCrear ? creada : !creada);
  });
  $("btn-desplegar").disabled = enCurso;
  $("btn-desplegar").textContent = obligacion ? "Crear otra obligacion" : "Crear mi obligacion";
  $("selector-obligacion").disabled = enCurso;
  $("btn-refrescar").hidden = !obligacion;
  $("btn-refrescar").disabled = enCurso;
}

function ponerEstadoVacio() {
  document.querySelectorAll("#tarjetas-estado .valor").forEach((v) => { v.textContent = "-"; });
}

function pasoSiguiente(estado) {
  if (!obligacion) return "Crea tu obligacion para empezar. Es una transaccion sin costo para ti.";
  if (!creada) return "Siguiente paso: inicializa la obligacion con una deuda y una cobertura (paso 1).";
  if (cerrada) return "La obligacion esta cerrada. Puedes crear otra con el boton Crear otra obligacion.";
  if (estado.cuota === 0n && estado.deuda > 0n) return "Siguiente paso: configura el saldo y la cuota fija (paso 2).";
  if (estado.recursos === 0n && estado.autorizado === 0n) return "Siguiente paso: registra un recaudo conciliado (paso 3).";
  if (estado.autorizado === 0n) return "Siguiente paso: evalua y autoriza el pago (paso 4).";
  return "Hay un pago autorizado: confirmalo (paso 5) o cancelalo (paso 6).";
}

async function refrescarEstado() {
  if (!obligacionLectura) { ponerEstadoVacio(); return; }
  const [estado, inicializada] = await Promise.all([
    obligacionLectura.consultarEstado({ blockTag: "latest" }),
    obligacionLectura.obligacionCreada({ blockTag: "latest" }),
  ]);
  creada = inicializada;
  cerrada = estado.cerrada;
  const insignia = $("estado-inicializacion");
  insignia.textContent = creada ? (cerrada ? "Cerrada" : "Inicializada") : "Pendiente de inicializar";
  insignia.className = `badge ${creada ? "no" : "pendiente"}`;
  $("v-id").textContent = estado.id || "(sin inicializar)";
  $("v-deuda").textContent = formatear(estado.deuda);
  $("v-cuota").textContent = formatear(estado.cuota);
  $("v-recursos").textContent = formatear(estado.recursos);
  $("v-reserva").textContent = formatear(estado.reservaRequerida);
  $("v-autorizado").textContent = formatear(estado.autorizado);
  $("v-excedente").textContent = formatear(estado.excedente);
  $("v-recaudado").textContent = formatear(estado.recaudadoHistorico);
  $("v-pagado").textContent = formatear(estado.pagadoHistorico);
  $("v-bloqueada").innerHTML = badge(estado.bloqueada);
  $("v-cerrada").innerHTML = badge(estado.cerrada);
  $("siguiente-paso").textContent = pasoSiguiente(estado);
  if (!$("co-id").value) $("co-id").value = `OBLIGACION-${cuenta.slice(2, 8).toUpperCase()}`;
  actualizarControles();
}

// ---------- Registro de eventos ----------

function agregarEvento(texto, cuando = new Date().toLocaleTimeString()) {
  const li = document.createElement("li");
  li.textContent = `[${cuando}] ${texto}`;
  $("registro-eventos").prepend(li);
}

function describirLog(log) {
  try {
    const p = interfazObligacion.parseLog(log);
    if (!p) return undefined;
    const datos = p.args.map((a) => formatear(a)).join(", ");
    return `${p.name}(${datos})`;
  } catch { return undefined; }
}

async function cargarHistorial() {
  $("registro-eventos").replaceChildren();
  if (!obligacionLectura) return;
  try {
    const actual = await proveedorLectura.getBlockNumber();
    const logs = await proveedorLectura.getLogs({
      address: await obligacionLectura.getAddress(),
      fromBlock: Math.max(0, actual - 45000),
      toBlock: actual,
    });
    logs.forEach((log) => {
      const texto = describirLog(log);
      if (texto) agregarEvento(texto, `bloque ${log.blockNumber}`);
    });
  } catch {
    agregarEvento("No se pudo cargar el historial anterior.", "aviso");
  }
}

// ---------- Obligacion ----------

// La primera obligacion conserva el identificador original; las siguientes llevan sufijo -N.
const idFactory = (n) => (n === 1 ? `OBL-${cuenta.toLowerCase()}` : `OBL-${cuenta.toLowerCase()}-${n}`);
let listaObligaciones = [];

async function cargarLista() {
  listaObligaciones = [];
  for (let n = 1; ; n++) {
    const d = await factoryLectura.obligacionPorIdentificador(idFactory(n), { blockTag: "latest" });
    if (d === ethers.ZeroAddress) break;
    listaObligaciones.push(d);
  }
  const selector = $("selector-obligacion");
  selector.replaceChildren(...listaObligaciones.map((d, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = `Obligacion #${i + 1} - ${abreviar(d)}`;
    return o;
  }));
  selector.hidden = listaObligaciones.length === 0;
}

async function cargarObligacion(indice) {
  if (indice === undefined) {
    await cargarLista();
    indice = listaObligaciones.length - 1;
  }
  const direccion = listaObligaciones[indice] ?? ethers.ZeroAddress;
  if (direccion !== ethers.ZeroAddress) $("selector-obligacion").value = String(indice);
  $("registro-eventos").replaceChildren();
  if (direccion === ethers.ZeroAddress) {
    obligacion = obligacionLectura = undefined;
    creada = cerrada = false;
    $("direccion-obligacion").textContent = "Aun no tienes una obligacion";
    $("enlace-contrato").hidden = true;
    const insignia = $("estado-inicializacion");
    insignia.textContent = "Sin crear";
    insignia.className = "badge pendiente";
    $("siguiente-paso").textContent = pasoSiguiente({});
    ponerEstadoVacio();
    $("registro-eventos").replaceChildren();
    actualizarControles();
    return;
  }
  obligacion = new ethers.Contract(direccion, abiObligacion, signer);
  obligacionLectura = new ethers.Contract(direccion, abiObligacion, proveedorLectura);
  $("direccion-obligacion").textContent = direccion;
  $("enlace-contrato").href = `${EXPLORER}/address/${direccion}`;
  $("enlace-contrato").hidden = false;
  await refrescarEstado();
  await cargarHistorial();
}

async function ejecutarTx(etiquetaExito, enviar) {
  if (enCurso) return;
  enCurso = true;
  actualizarControles();
  try {
    mensaje("Procesando... confirma en pocos segundos, no cierres la pagina.", "info");
    const tx = await enviar();
    mensaje("Transaccion enviada. Esperando confirmacion en la red...", "info");
    const recibo = await tx.wait();
    (recibo.logs || []).forEach((log) => {
      const texto = describirLog(log);
      if (texto) agregarEvento(texto);
    });
    return { recibo, etiquetaExito };
  } catch (e) {
    console.error(e);
    mensaje(describirError(e), "error");
    return undefined;
  } finally {
    enCurso = false;
    actualizarControles();
  }
}

const RESULTADOS = {
  0: "Pago autorizado por el valor total de la cuota.",
  1: "Pago parcial autorizado: los recursos solo cubren una parte de la cuota.",
  2: "Pago no autorizado: los recursos no superan la reserva requerida.",
  3: "Revision manual requerida (la obligacion esta bloqueada).",
};

async function crearMiObligacion() {
  const resultado = await ejecutarTx("", () => factory.crearFuentePago(idFactory(listaObligaciones.length + 1)));
  if (!resultado) return;
  await cargarObligacion();
  mensaje("Tu obligacion fue creada. Ahora inicializala con una deuda y una cobertura (paso 1).", "ok", resultado.recibo.hash);
}

const ACCIONES = {
  crearObligacion: {
    exito: "Obligacion inicializada. Siguiente paso: configura saldo y cuota (paso 2).",
    args: () => [
      campoTexto("co-id", "Identificador"),
      campoNumero("co-deuda", "Deuda inicial", { permitirCero: false }),
      campoNumero("co-reserva", "Cobertura de cuota (%)", { permitirCero: false }),
    ],
  },
  actualizarSaldoYCuota: {
    exito: "Saldo y cuota actualizados. Siguiente paso: registra un recaudo (paso 3).",
    args: () => [campoNumero("asc-deuda", "Deuda pendiente"), campoNumero("asc-cuota", "Cuota fija")],
  },
  registrarRecaudo: {
    exito: "Recaudo registrado. Siguiente paso: evalua y autoriza el pago (paso 4).",
    args: () => [campoTexto("rr-ref", "Referencia"), campoNumero("rr-valor", "Valor", { permitirCero: false })],
  },
  evaluarYAutorizarPago: { exito: "Evaluacion completada.", args: () => [] },
  confirmarPagoEjecutado: {
    exito: "Pago confirmado. Los saldos fueron actualizados.",
    args: () => [campoTexto("cpe-ref", "Referencia de pago")],
  },
  cancelarAutorizacion: { exito: "Autorizacion cancelada. Puedes evaluar de nuevo.", args: () => [] },
  confirmarGiroExcedente: {
    exito: "Giro de excedente confirmado.",
    args: () => [campoTexto("cge-ref", "Referencia de giro")],
  },
  registrarEvidencia: {
    exito: "Evidencia registrada (se guardo su huella digital, no el documento).",
    funcion: "registrarEvidencia",
    args: () => [
      ethers.keccak256(ethers.toUtf8Bytes(campoTexto("re-texto", "Documento"))),
      campoTexto("re-tipo", "Tipo"),
    ],
  },
  bloquear: {
    exito: "Obligacion bloqueada.",
    funcion: "actualizarBloqueo",
    args: () => [true, campoTexto("ab-motivo", "Motivo")],
  },
  desbloquear: {
    exito: "Obligacion desbloqueada.",
    funcion: "actualizarBloqueo",
    args: () => [false, campoTexto("ab-motivo", "Motivo")],
  },
  registrarPazYSalvo: { exito: "Paz y salvo registrado.", args: () => [] },
  cerrarObligacion: { exito: "Obligacion cerrada.", args: () => [] },
};

async function ejecutarAccion(nombre) {
  const def = ACCIONES[nombre];
  const funcion = def.funcion || nombre;
  let args;
  try {
    args = def.args();
    // Simulacion previa: detecta el motivo del rechazo antes de enviar la transaccion.
    const simulacion = await obligacionLectura[funcion].staticCall(...args, { from: cuenta });
    const resultado = await ejecutarTx(def.exito, () => obligacion[funcion](...args));
    if (!resultado) return;
    await refrescarEstado();
    if (nombre === "evaluarYAutorizarPago") {
      const texto = RESULTADOS[Number(simulacion[0])] || def.exito;
      agregarEvento(`Resultado de la evaluacion: ${texto} Valor autorizado: ${formatear(simulacion[1])}`);
      mensaje(`${texto} Valor autorizado: ${formatear(simulacion[1])}.`, "ok", resultado.recibo.hash);
    } else {
      mensaje(def.exito, "ok", resultado.recibo.hash);
    }
  } catch (e) {
    mensaje(describirError(e), "error");
  }
}

// ---------- Sesion ----------

async function conectar(account) {
  signer = await ethers6Adapter.signer.toEthers({ client, chain: sepolia, account });
  cuenta = await signer.getAddress();
  factory = new ethers.Contract(FACTORY, abiFactory, signer);
  factoryLectura = new ethers.Contract(FACTORY, abiFactory, proveedorLectura);
  $("cuenta-conectada").textContent = `${abreviar(cuenta)}`;
  $("btn-salir").hidden = false;
  $("panel-login").hidden = true;
  $("contenido-app").hidden = false;
  await cargarObligacion();
}

async function salir() {
  try { await wallet.disconnect(); } catch { /* sesion ya cerrada */ }
  signer = cuenta = factory = factoryLectura = obligacion = obligacionLectura = undefined;
  creada = cerrada = enCurso = false;
  $("contenido-app").hidden = true;
  $("panel-login").hidden = false;
  $("bloque-codigo").hidden = true;
  $("codigo").value = "";
  $("cuenta-conectada").textContent = "No conectado";
  $("btn-salir").hidden = true;
  mensaje("Sesion cerrada.", "ok");
}

async function enviarCodigo() {
  try {
    const email = campoTexto("email", "Correo electronico");
    $("btn-codigo").disabled = true;
    await preAuthenticate({ client, strategy: "email", email });
    $("bloque-codigo").hidden = false;
    $("codigo").focus();
    mensaje(`Enviamos un codigo a ${email}. Revisa tu bandeja (y spam).`, "ok");
  } catch (e) {
    mensaje(describirError(e), "error");
  } finally {
    $("btn-codigo").disabled = false;
  }
}

async function entrar() {
  try {
    const email = campoTexto("email", "Correo electronico");
    const verificationCode = campoTexto("codigo", "Codigo recibido");
    $("btn-entrar").disabled = true;
    mensaje("Verificando codigo...", "info");
    const account = await wallet.connect({ client, chain: sepolia, strategy: "email", email, verificationCode });
    await conectar(account);
    mensaje("Bienvenido. Tu cuenta segura esta lista.", "ok");
  } catch (e) {
    mensaje(describirError(e), "error");
  } finally {
    $("btn-entrar").disabled = false;
  }
}

$("btn-codigo").addEventListener("click", enviarCodigo);
$("btn-entrar").addEventListener("click", entrar);
$("btn-salir").addEventListener("click", salir);
$("btn-desplegar").addEventListener("click", crearMiObligacion);
$("selector-obligacion").addEventListener("change", async (ev) => {
  try { await cargarObligacion(Number(ev.target.value)); } catch (e) { mensaje(describirError(e), "error"); }
});
$("btn-refrescar").addEventListener("click", async () => {
  try { await refrescarEstado(); mensaje("Estado actualizado.", "ok"); } catch (e) { mensaje(describirError(e), "error"); }
});
document.querySelectorAll("[data-accion]").forEach((boton) => {
  boton.disabled = true;
  boton.addEventListener("click", () => ejecutarAccion(boton.dataset.accion));
});
actualizarControles();

if (!CLIENT_ID || !FACTORY) {
  mensaje("Falta configurar VITE_THIRDWEB_CLIENT_ID y VITE_FACTORY_ADDRESS (.env).", "error");
} else {
  // Restaura la sesion si el usuario ya habia ingresado antes.
  wallet.autoConnect({ client, chain: sepolia }).then(conectar).catch(() => {});
}
