import { adminApi } from '../services/adminApi.js';
import { vehicleApi } from '../services/vehicleApi.js';
import { notificar } from '../state/store.js';
import { mensajeUsuario } from '../utils/errors.js';  

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function initAdminView({
  getSession,
  getActiveVehicleId,
  onSeleccionarVehiculo,
  onRecargarCatalogoYDemo,
  onSetReservaInvitada,
} = {}) {
  const subtabsEl = document.getElementById('admin-subtabs');
  const contenido = document.getElementById('admin-contenido');
  let activeTab = null;

  let invitadoTimer = null;

  function formatearTiempo(seg) {
    const s = Math.max(0, Math.round(seg));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function detenerTimerInvitado() {
    if (invitadoTimer) {
      clearInterval(invitadoTimer);
      invitadoTimer = null;
    }
    ocultarContadorGlobal();
  }

  function mostrarContadorGlobal(seg) {
    const badge = document.getElementById('invitado-timer');
    const valor = document.getElementById('invitado-timer-valor');
    if (!badge || !valor) return;
    badge.hidden = false;
    valor.textContent = formatearTiempo(seg);
    // Se pone rojo en los últimos 30 segundos
    badge.classList.toggle('text-bg-danger', seg <= 30);
    badge.classList.toggle('text-bg-warning', seg > 30);
  }

  function ocultarContadorGlobal() {
    const badge = document.getElementById('invitado-timer');
    if (badge) badge.hidden = true;
  }

  function renderSubtabs(tabs) {
    if (!subtabsEl) return;
    if (!tabs.some((t) => t.id === activeTab)) activeTab = tabs[0]?.id || null;

    subtabsEl.innerHTML = tabs
      .map(
        (t) => `
        <button type="button" class="subtab-btn ${t.id === activeTab ? 'is-active' : ''}" data-subtab="${t.id}">
          <i class="bi ${t.icon} me-1"></i>${esc(t.label)}
        </button>`
      )
      .join('');

    subtabsEl.querySelectorAll('[data-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.subtab;
        renderCurrent();
      });
    });
  }

  // ==================== PESTAÑAS DE ADMINISTRADOR ====================
  async function renderAdminVehiculos() {
    const vehiculos = (await vehicleApi.listarVehiculos()) || [];
    contenido.innerHTML = `
      <div class="card bg-body-tertiary border-secondary mb-3">
        <div class="card-body">
          <h3 class="h6 mb-2">Crear nuevo vehículo</h3>
          <form id="form-new-veh" class="row g-2">
            <div class="col-12 col-md-4"><input id="nv-nombre" class="form-control form-control-sm" placeholder="Nombre *" required></div>
            <div class="col-6 col-md-3"><input id="nv-modelo" class="form-control form-control-sm" placeholder="Modelo"></div>
            <div class="col-6 col-md-3"><input id="nv-mcu" class="form-control form-control-sm" placeholder="Microcontrolador (ej. ESP8266)"></div>
            <div class="col-12 col-md-2">
              <select id="nv-estado" class="form-select form-select-sm">
                <option value="DISPONIBLE">DISPONIBLE</option>
                <option value="EXHIBICION">EXHIBICION</option>
                <option value="ASIGNADO">ASIGNADO</option>
                <option value="MANTENIMIENTO">MANTENIMIENTO</option>
              </select>
            </div>
            <div class="col-12 col-md-10"><input id="nv-desc" class="form-control form-control-sm" placeholder="Descripción"></div>
            <div class="col-12 col-md-2"><button type="submit" class="btn btn-success btn-sm w-100">Crear</button></div>
          </form>
        </div>
      </div>

      <div class="card bg-body-tertiary border-secondary">
        <div class="card-body">
          <h3 class="h6 mb-2">Vehículos registrados (${vehiculos.length})</h3>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead><tr><th>ID</th><th>Nombre</th><th>Modelo</th><th>MCU</th><th>Estado</th><th>Activo</th><th>Acciones</th></tr></thead>
              <tbody>
                ${vehiculos.map((v) => `
                  <tr data-vid="${v.id_vehiculo}">
                    <td>${v.id_vehiculo}</td>
                    <td><input class="form-control form-control-sm v-nombre" value="${esc(v.nombre)}"></td>
                    <td><input class="form-control form-control-sm v-modelo" value="${esc(v.modelo || '')}"></td>
                    <td><input class="form-control form-control-sm v-mcu" value="${esc(v.microcontrolador || '')}"></td>
                    <td>
                      <select class="form-select form-select-sm v-estado">
                        ${['DISPONIBLE', 'ASIGNADO', 'EXHIBICION', 'MANTENIMIENTO']
                          .map((st) => `<option value="${st}" ${v.estado_comercial === st ? 'selected' : ''}>${st}</option>`)
                          .join('')}
                      </select>
                    </td>
                    <td><input type="checkbox" class="form-check-input v-activo" ${v.activo ? 'checked' : ''}></td>
                    <td class="text-nowrap">
                      <button type="button" class="btn btn-outline-info btn-sm btn-v-usar" title="Controlar unidad"><i class="bi bi-joystick"></i></button>
                      <button type="button" class="btn btn-outline-success btn-sm btn-v-save" title="Guardar"><i class="bi bi-check-lg"></i></button>
                      <button type="button" class="btn btn-outline-danger btn-sm btn-v-del" title="Eliminar"><i class="bi bi-trash"></i></button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    document.getElementById('form-new-veh')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await vehicleApi.crearVehiculo({
          nombre: document.getElementById('nv-nombre').value.trim(),
          modelo: document.getElementById('nv-modelo').value.trim() || null,
          microcontrolador: document.getElementById('nv-mcu').value.trim() || null,
          descripcion: document.getElementById('nv-desc').value.trim() || null,
          estado_comercial: document.getElementById('nv-estado').value,
        });
        notificar('Vehículo creado exitosamente', 'ok');
        await renderCurrent();
      } catch (err) {
        notificar(mensajeUsuario(err), 'error');
      }
    });

    contenido.querySelectorAll('.btn-v-usar').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.closest('tr').dataset.vid);
        await onSeleccionarVehiculo?.(id);
        notificar(`Unidad #${id} activa en Control y Monitoreo`, 'ok');
      });
    });

    contenido.querySelectorAll('.btn-v-save').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tr = btn.closest('tr');
        const id = Number(tr.dataset.vid);
        const orig = vehiculos.find((x) => x.id_vehiculo === id) || {};
        try {
          await vehicleApi.actualizarVehiculo(id, {
            nombre: tr.querySelector('.v-nombre').value.trim(),
            modelo: tr.querySelector('.v-modelo').value.trim() || null,
            microcontrolador: tr.querySelector('.v-mcu').value.trim() || null,
            descripcion: orig.descripcion ?? null,
            estado_comercial: tr.querySelector('.v-estado').value,
            activo: tr.querySelector('.v-activo').checked,
          });
          notificar(`Vehículo #${id} actualizado`, 'ok');
          await onRecargarCatalogoYDemo?.();
        } catch (err) {
          notificar(mensajeUsuario(err), 'error');
        }
      });
    });

    contenido.querySelectorAll('.btn-v-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.closest('tr').dataset.vid);
        if (!confirm(`¿Eliminar el vehículo #${id}?`)) return;
        try {
          await vehicleApi.eliminarVehiculo(id);
          notificar(`Vehículo #${id} eliminado`, 'ok');
          await renderCurrent();
        } catch (err) {
          notificar(mensajeUsuario(err), 'error');
        }
      });
    });
  }

  async function renderAdminComandos() {
    const vehiculos = (await vehicleApi.listarVehiculos()) || [];
    const selId = Number(contenido.querySelector('#cmd-veh-select')?.value || getActiveVehicleId?.() || vehiculos[0]?.id_vehiculo || 1);
    const comandos = vehiculos.length ? (await vehicleApi.listarComandos(selId)) || [] : [];

    contenido.innerHTML = `
      <div class="card bg-body-tertiary border-secondary mb-3">
        <div class="card-body">
          <div class="row g-2 align-items-center mb-3">
            <div class="col-12 col-md-4"><label class="form-label form-label-sm mb-0">Vehículo a configurar:</label></div>
            <div class="col-12 col-md-8">
              <select id="cmd-veh-select" class="form-select form-select-sm">
                ${vehiculos.map((v) => `<option value="${v.id_vehiculo}" ${v.id_vehiculo === selId ? 'selected' : ''}>#${v.id_vehiculo} · ${esc(v.nombre)}</option>`).join('')}
              </select>
            </div>
          </div>

          <form id="form-new-cmd" class="row g-2">
            <div class="col-5 col-md-4"><input id="nc-nombre" class="form-control form-control-sm" placeholder="Nombre (ej. AVANZAR)" required></div>
            <div class="col-3 col-md-2"><input id="nc-codigo" type="number" class="form-control form-control-sm" placeholder="Código" required></div>
            <div class="col-4 col-md-4"><input id="nc-desc" class="form-control form-control-sm" placeholder="Descripción"></div>
            <div class="col-12 col-md-2"><button type="submit" class="btn btn-success btn-sm w-100">+ Comando</button></div>
          </form>
        </div>
      </div>

      <div class="card bg-body-tertiary border-secondary">
        <div class="card-body">
          <h3 class="h6 mb-2">Comandos de la unidad #${selId}</h3>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead><tr><th>ID</th><th>Nombre</th><th>Código</th><th>Descripción</th><th>Activo</th><th>Acciones</th></tr></thead>
              <tbody>
                ${comandos.map((c) => `
                  <tr data-cid="${c.id_comando}">
                    <td>${c.id_comando}</td>
                    <td><input class="form-control form-control-sm c-nombre" value="${esc(c.nombre)}"></td>
                    <td><input type="number" class="form-control form-control-sm c-codigo" value="${c.codigo}"></td>
                    <td><input class="form-control form-control-sm c-desc" value="${esc(c.descripcion || '')}"></td>
                    <td><input type="checkbox" class="form-check-input c-activo" ${c.activo ? 'checked' : ''}></td>
                    <td class="text-nowrap">
                      <button type="button" class="btn btn-outline-success btn-sm btn-c-save"><i class="bi bi-check-lg"></i></button>
                      <button type="button" class="btn btn-outline-danger btn-sm btn-c-del"><i class="bi bi-trash"></i></button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    document.getElementById('cmd-veh-select')?.addEventListener('change', () => renderAdminComandos());

    document.getElementById('form-new-cmd')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await vehicleApi.crearComando({
          id_vehiculo: selId,
          nombre: document.getElementById('nc-nombre').value.trim().toUpperCase(),
          codigo: Number(document.getElementById('nc-codigo').value),
          descripcion: document.getElementById('nc-desc').value.trim() || null,
        });
        notificar('Comando creado', 'ok');
        await onRecargarCatalogoYDemo?.();
        await renderAdminComandos();
      } catch (err) {
        notificar(mensajeUsuario(err), 'error');
      }
    });

    contenido.querySelectorAll('.btn-c-save').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tr = btn.closest('tr');
        const idComando = Number(tr.dataset.cid);
        try {
          await vehicleApi.actualizarComando(idComando, {
            nombre: tr.querySelector('.c-nombre').value.trim().toUpperCase(),
            codigo: Number(tr.querySelector('.c-codigo').value),
            descripcion: tr.querySelector('.c-desc').value.trim() || null,
            activo: tr.querySelector('.c-activo').checked,
          });
          notificar('Comando actualizado', 'ok');
          await onRecargarCatalogoYDemo?.();
        } catch (err) {
          notificar(mensajeUsuario(err), 'error');
        }
      });
    });

    contenido.querySelectorAll('.btn-c-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idComando = Number(btn.closest('tr').dataset.cid);
        if (!confirm(`¿Eliminar comando #${idComando}?`)) return;
        try {
          await vehicleApi.eliminarComando(idComando);
          notificar('Comando eliminado', 'ok');
          await onRecargarCatalogoYDemo?.();
          await renderAdminComandos();
        } catch (err) {
          notificar(mensajeUsuario(err), 'error');
        }
      });
    });
  }

  async function renderGestorDemos({ soloPropiasUsuario = false } = {}) {
    const sesion = getSession();
    const vehiculos = soloPropiasUsuario
      ? (await vehicleApi.listarMisVehiculos(sesion.id_usuario)) || []
      : (await vehicleApi.listarVehiculos()) || [];

    if (!vehiculos.length) {
      contenido.innerHTML = `<div class="alert alert-secondary small">No tienes vehículos asignados para configurar demos.</div>`;
      return;
    }

    const selVehId = Number(contenido.querySelector('#demo-veh-select')?.value || getActiveVehicleId?.() || vehiculos[0].id_vehiculo);
    const [demosRaw, comandosRaw] = await Promise.all([
      soloPropiasUsuario
        ? vehicleApi.listarDemosVisibles(selVehId, sesion.id_usuario)
        : vehicleApi.listarDemos(selVehId),
      vehicleApi.listarComandos(selVehId),
    ]);
    const demos = Array.isArray(demosRaw) ? demosRaw : [];
    const comandos = (Array.isArray(comandosRaw) ? comandosRaw : []).filter((c) => c.activo);

    const selDemoId = Number(contenido.querySelector('#demo-edit-select')?.value || demos[0]?.id_demo || 0);
    const demoActual = demos.find((d) => d.id_demo === selDemoId) || null;
    const puedeEditarDemo = demoActual
      ? !soloPropiasUsuario || Number(demoActual.id_usuario_creador) === Number(sesion.id_usuario)
      : false;
    const movimientos = demoActual ? (await vehicleApi.obtenerMovimientosDemo(demoActual.id_demo)) || [] : [];

    contenido.innerHTML = `
      <div class="card bg-body-tertiary border-secondary mb-3">
        <div class="card-body">
          <div class="row g-2 align-items-center mb-3">
            <div class="col-12 col-md-4"><label class="form-label form-label-sm mb-0">Unidad:</label></div>
            <div class="col-12 col-md-8">
              <select id="demo-veh-select" class="form-select form-select-sm">
                ${vehiculos.map((v) => `<option value="${v.id_vehiculo}" ${v.id_vehiculo === selVehId ? 'selected' : ''}>#${v.id_vehiculo} · ${esc(v.nombre)}</option>`).join('')}
              </select>
            </div>
          </div>

          <h3 class="h6 mb-2">${soloPropiasUsuario ? 'Crear nueva demo privada' : 'Crear demo de empresa'}</h3>
          <form id="form-new-demo" class="row g-2">
            <div class="col-12 col-md-4"><input id="nd-nombre" class="form-control form-control-sm" placeholder="Nombre de la demo *" required></div>
            <div class="col-12 col-md-6"><input id="nd-desc" class="form-control form-control-sm" placeholder="Descripción"></div>
            <div class="col-12 col-md-2"><button type="submit" class="btn btn-warning btn-sm w-100">Crear demo</button></div>
          </form>
        </div>
      </div>

      <div class="card bg-body-tertiary border-secondary mb-3">
        <div class="card-body">
          <div class="row g-2 align-items-center mb-2">
            <div class="col-12 col-md-4"><label class="form-label form-label-sm mb-0">Seleccionar demo:</label></div>
            <div class="col-12 col-md-8">
              <select id="demo-edit-select" class="form-select form-select-sm">
                ${demos.length ? demos.map((d) => `<option value="${d.id_demo}" ${d.id_demo === selDemoId ? 'selected' : ''}>#${d.id_demo} · ${esc(d.nombre)} [${esc(d.tipo_demo || 'EMPRESA')}]</option>`).join('') : '<option value="0">Sin demos registradas</option>'}
              </select>
            </div>
          </div>

          ${
            demoActual
              ? `
                <form id="form-upd-demo" class="row g-2 align-items-center mb-3">
                  <div class="col-12 col-md-4"><input id="ud-nombre" class="form-control form-control-sm" value="${esc(demoActual.nombre)}" ${!puedeEditarDemo ? 'disabled' : ''} required></div>
                  <div class="col-12 col-md-4"><input id="ud-desc" class="form-control form-control-sm" value="${esc(demoActual.descripcion || '')}" ${!puedeEditarDemo ? 'disabled' : ''}></div>
                  <div class="col-4 col-md-2">
                    <div class="form-check">
                      <input id="ud-activo" type="checkbox" class="form-check-input" ${demoActual.activo ? 'checked' : ''} ${!puedeEditarDemo ? 'disabled' : ''}>
                      <label for="ud-activo" class="form-check-label small">Activa</label>
                    </div>
                  </div>
                  <div class="col-8 col-md-2 text-end text-nowrap">
                    ${
                      puedeEditarDemo
                        ? `<button type="submit" class="btn btn-outline-success btn-sm"><i class="bi bi-check-lg"></i></button>
                           <button type="button" id="btn-del-demo" class="btn btn-outline-danger btn-sm"><i class="bi bi-trash"></i></button>`
                        : `<span class="badge text-bg-secondary">Solo lectura (Empresa)</span>`
                    }
                  </div>
                </form>

                ${
                  puedeEditarDemo
                    ? `
                      <form id="form-add-mov" class="row g-2 mb-3">
                        <div class="col-12 col-md-4">
                          <select id="am-cmd" class="form-select form-select-sm" required>
                            ${comandos.map((c) => `<option value="${c.id_comando}">${esc(c.nombre)} (${c.codigo})</option>`).join('')}
                          </select>
                        </div>
                        <div class="col-4 col-md-2"><input id="am-orden" type="number" class="form-control form-control-sm" min="1" value="${movimientos.length + 1}" placeholder="Orden" required></div>
                        <div class="col-4 col-md-2"><input id="am-dur" type="number" class="form-control form-control-sm" min="0" max="60000" value="1000" placeholder="Dur (ms)" required></div>
                        <div class="col-4 col-md-2"><input id="am-pausa" type="number" class="form-control form-control-sm" min="0" max="60000" value="250" placeholder="Pausa (ms)" required></div>
                        <div class="col-12 col-md-2"><button type="submit" class="btn btn-success btn-sm w-100">+ Paso</button></div>
                      </form>
                    `
                    : ''
                }

                <div class="table-responsive">
                  <table class="table table-sm align-middle mb-0">
                    <thead><tr><th>Orden</th><th>Comando</th><th>Duración (ms)</th><th>Pausa (ms)</th>${puedeEditarDemo ? '<th></th>' : ''}</tr></thead>
                    <tbody>
                      ${movimientos.map((m) => `
                        <tr data-mid="${m.id_demo_movimiento}">
                          <td>${m.orden}</td>
                          <td>${esc(m.comando_nombre || m.nombre || m.id_comando)}</td>
                          <td>${m.duracion_ms}</td>
                          <td>${m.pausa_ms}</td>
                          ${puedeEditarDemo ? `<td><button type="button" class="btn btn-outline-danger btn-sm btn-m-del"><i class="bi bi-trash"></i></button></td>` : ''}
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `
              : ''
          }
        </div>
      </div>
    `;

    document.getElementById('demo-veh-select')?.addEventListener('change', () => renderGestorDemos({ soloPropiasUsuario }));
    document.getElementById('demo-edit-select')?.addEventListener('change', () => renderGestorDemos({ soloPropiasUsuario }));

    document.getElementById('form-new-demo')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await vehicleApi.crearDemo({
          id_vehiculo: selVehId,
          id_usuario_creador: sesion.id_usuario,
          tipo_demo: soloPropiasUsuario ? 'PRIVADA' : 'EMPRESA',
          nombre: document.getElementById('nd-nombre').value.trim(),
          descripcion: document.getElementById('nd-desc').value.trim() || null,
        });
        notificar('Demo creada en RDS', 'ok');
        await onRecargarCatalogoYDemo?.();
        await renderGestorDemos({ soloPropiasUsuario });
      } catch (err) {
        notificar(mensajeUsuario(err), 'error');
      }
    });

    document.getElementById('form-upd-demo')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await vehicleApi.actualizarDemo(demoActual.id_demo, {
          nombre: document.getElementById('ud-nombre').value.trim(),
          descripcion: document.getElementById('ud-desc').value.trim() || null,
          activo: document.getElementById('ud-activo').checked,
        });
        notificar('Demo actualizada', 'ok');
        await onRecargarCatalogoYDemo?.();
      } catch (err) {
        notificar(mensajeUsuario(err), 'error');
      }
    });

    document.getElementById('btn-del-demo')?.addEventListener('click', async () => {
      if (!confirm(`¿Eliminar la demo "${demoActual.nombre}"?`)) return;
      try {
        await vehicleApi.eliminarDemo(demoActual.id_demo);
        notificar('Demo eliminada', 'ok');
        await onRecargarCatalogoYDemo?.();
        await renderGestorDemos({ soloPropiasUsuario });
      } catch (err) {
        notificar(mensajeUsuario(err), 'error');
      }
    });

    document.getElementById('form-add-mov')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await vehicleApi.agregarMovimientoDemo({
          id_demo: demoActual.id_demo,
          id_comando: Number(document.getElementById('am-cmd').value),
          orden: Number(document.getElementById('am-orden').value),
          duracion_ms: Number(document.getElementById('am-dur').value),
          pausa_ms: Number(document.getElementById('am-pausa').value),
        });
        notificar('Paso agregado', 'ok');
        await renderGestorDemos({ soloPropiasUsuario });
      } catch (err) {
        notificar(mensajeUsuario(err), 'error');
      }
    });

    contenido.querySelectorAll('.btn-m-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idMov = Number(btn.closest('tr').dataset.mid);
        try {
          await vehicleApi.eliminarMovimientoDemo(idMov);
          notificar('Paso eliminado', 'ok');
          await renderGestorDemos({ soloPropiasUsuario });
        } catch (err) {
          notificar(mensajeUsuario(err), 'error');
        }
      });
    });
  }

  async function renderAdminUsuarios() {
    const sesion = getSession();
    const [usuarios, vehiculos, asignacionesActivas] = await Promise.all([
      adminApi.listarUsuarios(),
      vehicleApi.listarVehiculos(),
      adminApi.listarAsignacionesActivas(),
    ]);

    const soloUsuarios = (usuarios || []).filter((u) => u.rol === 'USUARIO' && u.activo !== false);
    const activasLista = Array.isArray(asignacionesActivas) ? asignacionesActivas : [];
    const idsAsignados = new Set(activasLista.map((a) => Number(a.id_vehiculo)));
    const vehiculosDisponiblesParaAsignar = (vehiculos || []).filter(
      (v) => v.activo !== false && !idsAsignados.has(Number(v.id_vehiculo))
    );

    contenido.innerHTML = `
      <div class="card bg-body-tertiary border-secondary mb-3">
        <div class="card-body">
          <h3 class="h6 mb-2">Registrar nuevo usuario</h3>
          <form id="form-new-user" class="row g-2">
            <div class="col-12 col-md-3"><input id="nu-nombre" class="form-control form-control-sm" placeholder="Nombre *" required></div>
            <div class="col-12 col-md-4"><input id="nu-email" type="email" class="form-control form-control-sm" placeholder="Correo *" required></div>
            <div class="col-6 col-md-3"><input id="nu-pass" type="password" class="form-control form-control-sm" placeholder="Contraseña *" minlength="6" required></div>
            <div class="col-6 col-md-2">
              <select id="nu-rol" class="form-select form-select-sm">
                <option value="USUARIO">USUARIO</option>
                <option value="ADMINISTRADOR">ADMINISTRADOR</option>
                <option value="INVITADO">INVITADO</option>
              </select>
            </div>
            <div class="col-12 text-end"><button type="submit" class="btn btn-primary btn-sm">Crear usuario</button></div>
          </form>
        </div>
      </div>

      <div class="card bg-body-tertiary border-secondary mb-3">
        <div class="card-body">
          <h3 class="h6 mb-2">Asignar vehículo disponible a usuario</h3>
          <form id="form-asig" class="row g-2">
            <div class="col-12 col-md-5">
              <select id="as-user" class="form-select form-select-sm" ${!soloUsuarios.length ? 'disabled' : ''}>
                ${
                  soloUsuarios.length
                    ? soloUsuarios.map((u) => `<option value="${u.id_usuario}">${esc(u.nombre)} (${esc(u.email)})</option>`).join('')
                    : '<option value="">Sin usuarios con rol USUARIO</option>'
                }
              </select>
            </div>
            <div class="col-12 col-md-5">
              <select id="as-veh" class="form-select form-select-sm" ${!vehiculosDisponiblesParaAsignar.length ? 'disabled' : ''}>
                ${
                  vehiculosDisponiblesParaAsignar.length
                    ? vehiculosDisponiblesParaAsignar.map((v) => `<option value="${v.id_vehiculo}">#${v.id_vehiculo} · ${esc(v.nombre)}</option>`).join('')
                    : '<option value="">Todos los vehículos activos ya están asignados</option>'
                }
              </select>
            </div>
            <div class="col-12 col-md-2">
              <button type="submit" class="btn btn-success btn-sm w-100" ${!soloUsuarios.length || !vehiculosDisponiblesParaAsignar.length ? 'disabled' : ''}>Asignar</button>
            </div>
          </form>
        </div>
      </div>

      <div class="card bg-body-tertiary border-secondary">
        <div class="card-body">
          <h3 class="h6 mb-2">Asignaciones activas (${activasLista.length})</h3>
          ${
            !activasLista.length
              ? `<p class="small text-secondary mb-0">No hay asignaciones activas.</p>`
              : `<div class="table-responsive">
                  <table class="table table-sm align-middle mb-0">
                    <thead><tr><th>Vehículo</th><th>Usuario asignado</th><th>Acción</th></tr></thead>
                    <tbody>
                      ${activasLista.map((a) => `
                        <tr data-uid="${a.id_usuario}" data-vid="${a.id_vehiculo}">
                          <td>#${a.id_vehiculo} · ${esc(a.vehiculo_nombre)}</td>
                          <td>${esc(a.usuario_nombre)} (${esc(a.usuario_email)})</td>
                          <td><button type="button" class="btn btn-outline-danger btn-sm btn-rev-fila">Revocar</button></td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>`
          }
        </div>
      </div>
    `;

    let creandoUsuario = false;
    document.getElementById('form-new-user')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (creandoUsuario) return;
      creandoUsuario = true;
      try {
        await adminApi.crearUsuario({
          nombre: document.getElementById('nu-nombre').value.trim(),
          email: document.getElementById('nu-email').value.trim(),
          password: document.getElementById('nu-pass').value,
          rol: document.getElementById('nu-rol').value,
        });
        notificar('Usuario registrado', 'ok');
        await renderAdminUsuarios();
      } catch (err) {
        creandoUsuario = false;
        notificar(mensajeUsuario(err), 'error');
      }
    });

    let asignandoVehiculo = false;
    document.getElementById('form-asig')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (asignandoVehiculo) return;
      const idUsuario = Number(document.getElementById('as-user')?.value);
      const idVehiculo = Number(document.getElementById('as-veh')?.value);
      if (!idUsuario || !idVehiculo) return;
      asignandoVehiculo = true;
      try {
        await adminApi.asignarVehiculo({
          id_usuario: idUsuario,
          id_vehiculo: idVehiculo,
          asignado_por: sesion.id_usuario,
        });
        notificar('Vehículo asignado correctamente', 'ok');
        await renderAdminUsuarios();
      } catch (err) {
        asignandoVehiculo = false;
        notificar(mensajeUsuario(err), 'error');
      }
    });

    contenido.querySelectorAll('.btn-rev-fila').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tr = btn.closest('tr');
        const idUsuario = Number(tr?.dataset.uid);
        const idVehiculo = Number(tr?.dataset.vid);
        if (!idUsuario || !idVehiculo) return;
        if (!confirm(`¿Revocar la asignación del vehículo #${idVehiculo} a este usuario?`)) return;

        btn.disabled = true;
        try {
          await adminApi.revocarVehiculo({
            id_usuario: idUsuario,
            id_vehiculo: idVehiculo,
          });
          notificar(`Asignación del vehículo #${idVehiculo} revocada`, 'ok');
          await renderAdminUsuarios();
        } catch (err) {
          btn.disabled = false;
          notificar(`No se pudo revocar. ${mensajeUsuario(err)}`, 'error');
        }
      });
    });
  }

  async function renderAdminAuditoria() {
    const logs = (await adminApi.listarAuditoria({ limite: 30 })) || [];
    contenido.innerHTML = `
      <div class="card bg-body-tertiary border-secondary">
        <div class="card-body">
          <h3 class="h6 mb-2">Bitácora de auditoría (últimos 30 eventos)</h3>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Entidad</th><th>Detalle</th></tr></thead>
              <tbody>
                ${logs.map((a) => `
                  <tr>
                    <td class="small">${esc(a.fecha_hora || '')}</td>
                    <td class="small">${esc(a.usuario_email || a.id_usuario || 'Sistema')}</td>
                    <td><code>${esc(a.accion)}</code></td>
                    <td>${esc(a.entidad)}</td>
                    <td class="small">${esc(a.detalle || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== PESTAÑA DE UNIDADES DEL USUARIO ====================
  async function renderUsuarioUnidades() {
    const sesion = getSession();
    const lista = (await vehicleApi.listarMisVehiculos(sesion.id_usuario)) || [];
    contenido.innerHTML = `
      <div class="card bg-body-tertiary border-secondary">
        <div class="card-body">
          <h3 class="h6 mb-2">Mis vehículos asignados</h3>
          ${
            !lista.length
              ? `<p class="small text-secondary mb-0">No tienes vehículos asignados actualmente.</p>`
              : `<div class="row g-2 align-items-end">
                  <div class="col-12 col-md-8">
                    <select id="u-veh-select" class="form-select form-select-sm">
                      ${lista.map((v) => `<option value="${v.id_vehiculo}">#${v.id_vehiculo} · ${esc(v.nombre)} (${esc(v.modelo || '')})</option>`).join('')}
                    </select>
                  </div>
                  <div class="col-12 col-md-4">
                    <button id="btn-u-activar" type="button" class="btn btn-primary btn-sm w-100">Seleccionar unidad</button>
                  </div>
                </div>`
          }
        </div>
      </div>
    `;
    document.getElementById('btn-u-activar')?.addEventListener('click', async () => {
      const id = Number(document.getElementById('u-veh-select').value);
      await onSeleccionarVehiculo?.(id);
      notificar(`Unidad #${id} activa`, 'ok');
    });
  }

  // ==================== PESTAÑA DE INVITADO ====================
  async function renderInvitadoExhibicion() {
  const sesion = getSession();
  const catalogo = (await vehicleApi.listarCatalogo()) || [];
  contenido.innerHTML = `
    <div class="card bg-body-tertiary border-secondary">
      <div class="card-body">
        <h3 class="h6 mb-2">Unidades disponibles en exhibición</h3>
        ${
          !catalogo.length
            ? `<p class="small text-secondary mb-0">No hay unidades en exhibición disponibles en este momento.</p>`
            : `<div class="row g-2 align-items-end">
                <div class="col-12 col-md-7">
                  <select id="inv-veh" class="form-select form-select-sm">
                    ${catalogo.map((u) => `<option value="${u.id_vehiculo}">#${u.id_vehiculo} · ${esc(u.nombre)}</option>`).join('')}
                  </select>
                </div>
                <div class="col-6 col-md-2">
                  <label for="inv-seg" class="form-label form-label-sm">Segundos (máx. 300)</label>
                  <input id="inv-seg" type="number" class="form-control form-control-sm" min="30" max="300" value="180">
                </div>
                <div class="col-6 col-md-3"><button id="btn-inv-res" type="button" class="btn btn-info btn-sm w-100">Reservar prueba</button></div>
              </div>`
        }
        <div id="inv-status" class="mt-3 small text-secondary">Sin reserva activa</div>
      </div>
    </div>
  `;

  let reservando = false;

  document.getElementById('btn-inv-res')?.addEventListener('click', async (ev) => {
    if (reservando) return;
    const btn = ev.currentTarget;
    const idVehiculo = Number(document.getElementById('inv-veh')?.value);
    const idUsuario = Number(sesion?.id_usuario ?? sesion?.id);
    const MAX_SEGUNDOS_INVITADO = 300; // 5 minutos
    const rawSeg = Number(document.getElementById('inv-seg')?.value || MAX_SEGUNDOS_INVITADO);
    const duracionSeg = Math.max(30, Math.min(MAX_SEGUNDOS_INVITADO, rawSeg));

    if (!idVehiculo || !idUsuario) {
      notificar('Faltan datos de sesión o vehículo para reservar.', 'error');
      return;
    }

    reservando = true;
    btn.disabled = true;

    try {
      const ses = await adminApi.crearSesionInvitado({
        id_vehiculo: idVehiculo,
        id_usuario: idUsuario,
        duracion_seg: duracionSeg,
      });

      await onSeleccionarVehiculo?.(idVehiculo);
      await onSetReservaInvitada?.(true);
      notificar(`Sesión iniciada por ${duracionSeg}s`, 'ok');

      detenerTimerInvitado();
      const finMs = Date.now() + duracionSeg * 1000;

      const tick = async () => {
        const rest = Math.max(0, Math.ceil((finMs - Date.now()) / 1000));

        // Se busca el elemento en cada tick por si la vista se volvió a renderizar
        const box = document.getElementById('inv-status');
        if (box) {
          box.innerHTML = `Sesión activa · Token: <code>${esc(ses?.token_sesion || 'ACTIVA')}</code> · Tiempo restante: <strong>${formatearTiempo(rest)}</strong>`;
        }
        mostrarContadorGlobal(rest);

        if (rest <= 0) {
          detenerTimerInvitado();
          if (ses?.token_sesion) {
            try { await adminApi.cerrarSesionInvitado(ses.token_sesion, 'EXPIRADA'); } catch {}
          }
          await onSetReservaInvitada?.(false);
          const boxFin = document.getElementById('inv-status');
          if (boxFin) boxFin.textContent = 'Sesión expirada.';
          notificar('Tu sesión temporal ha expirado', 'warn');
          const btnActual = document.getElementById('btn-inv-res');
          if (btnActual) btnActual.disabled = false;
          reservando = false;
        }
      };

      tick();
      invitadoTimer = setInterval(tick, 1000);
    } catch (err) {
      reservando = false;
      btn.disabled = false;
      const extra = err?.status === 409
        ? 'La unidad ya tiene una sesión activa o no está en EXHIBICION.'
        : mensajeUsuario(err);
      notificar(`No se pudo reservar la prueba. ${extra}`, 'error');
    }
  });
}

  async function renderCurrent() {
    const sesion = getSession?.();
    if (!sesion || !contenido) return;
    contenido.innerHTML = `<p class="small text-secondary">Cargando…</p>`;

    try {
      if (sesion.rol === 'ADMINISTRADOR') {
        renderSubtabs([
          { id: 'vehiculos', label: 'Vehículos', icon: 'bi-truck-front' },
          { id: 'comandos', label: 'Comandos', icon: 'bi-terminal' },
          { id: 'demos', label: 'Demos', icon: 'bi-collection-play' },
          { id: 'usuarios', label: 'Usuarios', icon: 'bi-people' },
          { id: 'auditoria', label: 'Auditoría', icon: 'bi-journal-text' },
        ]);
        if (activeTab === 'vehiculos') await renderAdminVehiculos();
        else if (activeTab === 'comandos') await renderAdminComandos();
        else if (activeTab === 'demos') await renderGestorDemos({ soloPropiasUsuario: false });
        else if (activeTab === 'usuarios') await renderAdminUsuarios();
        else await renderAdminAuditoria();
      } else if (sesion.rol === 'USUARIO') {
        renderSubtabs([
          { id: 'mis-demos', label: 'Mis Demos', icon: 'bi-collection-play' },
          { id: 'mis-unidades', label: 'Mis Unidades', icon: 'bi-truck-front' },
        ]);
        if (activeTab === 'mis-unidades') await renderUsuarioUnidades();
        else await renderGestorDemos({ soloPropiasUsuario: true });
      } else {
        renderSubtabs([{ id: 'exhibicion', label: 'Exhibición', icon: 'bi-eye' }]);
        await renderInvitadoExhibicion();
      }
    } catch (err) {
      contenido.innerHTML = `<p class="text-danger small">${esc(mensajeUsuario(err))}</p>`;
    }
  }

  return {
    activar() { renderCurrent(); },
    desactivar() {},
    reset() {
      activeTab = null;
      detenerTimerInvitado();
    },
  };
}
