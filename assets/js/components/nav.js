import { $, $$ } from '../utils/dom.js';

export function initNav({ onEnter, isAuthenticated, canControl, canMonitor }) {
  const vistas = {
    control: $('#vista-control'),
    monitoreo: $('#vista-monitoreo'),
    administracion: $('#vista-administracion'),
  };
  const loginView = $('#vista-login');
  const navBar = $('#nav-vistas');
  const links = $$('[data-vista]');
  const linkMonitoreo = document.querySelector('[data-vista="monitoreo"]');
  let actual = null;

  const resolverVista = () => {
    if (location.hash === '#monitoreo') return 'monitoreo';
    if (location.hash === '#administracion') return 'administracion';
    return 'control';
  };

  const ir = (forzar = false) => {
    const authed = Boolean(isAuthenticated?.());
    if (!authed) {
      actual = null;
      if (loginView) loginView.hidden = false;
      if (navBar) navBar.hidden = true;
      Object.values(vistas).forEach((el) => {
        if (el) el.hidden = true;
      });
      document.title = 'Acceso · Excavadora IoT';
      return;
    }

    if (loginView) loginView.hidden = true;
    if (navBar) navBar.hidden = false;

    // Evaluar en cada refresco/navegación según la sesión actual
    const permitirMonitoreo = canMonitor ? Boolean(canMonitor()) : true;
    if (linkMonitoreo) {
      linkMonitoreo.hidden = !permitirMonitoreo;
    }

    let v = resolverVista();
    if (v === 'monitoreo' && !permitirMonitoreo) {
      v = canControl && canControl() ? 'control' : 'administracion';
      if (location.hash !== `#${v}`) {
        location.hash = `#${v}`;
      }
    }

    if (v === 'control' && canControl && !canControl()) {
      v = 'administracion';
      if (location.hash !== '#administracion') {
        location.hash = '#administracion';
      }
    }

    if (!forzar && v === actual) return;
    actual = v;

    Object.entries(vistas).forEach(([k, el]) => {
      if (el) el.hidden = k !== v;
    });

    links.forEach((a) =>
      a.dataset.vista === v
        ? a.setAttribute('aria-current', 'page')
        : a.removeAttribute('aria-current')
    );

    const titulos = {
      control: 'Control',
      monitoreo: 'Monitoreo',
      administracion:
        document.getElementById('label-vista-config')?.textContent || 'Configuración',
    };
    document.title = `${titulos[v] ?? 'Control'} · Excavadora IoT`;
    onEnter?.(v);
  };

  window.addEventListener('hashchange', () => ir(false));
  ir(true);

  return {
    refresh: () => ir(true),
  };
}