/**
 * Gate de autenticación para las 3 superficies restringidas (admin STAFF,
 * repartidor DRIVERS, analítica ADDV). Solo obtiene el token de Google en el
 * cliente — la autorización real (whitelist / dominio) la valida Apps Script
 * en cada request. Si el negocio aún no configuró `googleClientId` o
 * `appsScript.webAppUrl`, se muestra un aviso claro en vez de fallar en
 * silencio.
 */
(function () {
  function decodeJwtPayload_(token) {
    try {
      const payload = token.split('.')[1];
      return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    } catch (e) {
      return null;
    }
  }

  // Token de relleno con forma de JWT (no firmado) para saltar el botón de
  // Google en localhost — solo pinta la UI ya autenticada. Apps Script sigue
  // verificando criptográficamente el idToken real en cada request, así que
  // esto no da acceso real a datos STAFF/DRIVERS/ADDV, solo evita el login
  // repetido mientras se revisa el diseño en el navegador local.
  function buildLocalDevToken_() {
    const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = {
      email: 'dev@localhost',
      name: 'Dev Local',
      given_name: 'Dev',
      iat: nowSec,
      exp: nowSec + 6 * 3600
    };
    return b64url({ alg: 'none', typ: 'JWT' }) + '.' + b64url(payload) + '.local-dev';
  }

  function isLocalDev_() {
    return location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  }

  // --- "No cierres mi sesión salvo que no use esto en N días" (portal de
  // cliente: cuenta/perfil, cuenta/historial) --- el idToken de Google sigue
  // durando ~1h como siempre, pero mientras el cliente siga volviendo dentro
  // de la ventana de días configurada (opts.keepAliveDays), un token vencido
  // se renueva en silencio en vez de mandarlo a la pantalla de login.
  const ACTIVITY_KEY_ = 'lta_last_activity_ts';

  function touchActivity_() {
    localStorage.setItem(ACTIVITY_KEY_, String(Date.now()));
  }

  function getLastActivity_() {
    return Number(localStorage.getItem(ACTIVITY_KEY_)) || 0;
  }

  // --- Aviso antes de que expire el idToken de Google (~1h, lo fija Google,
  // no nosotros) --- el admin configura cuántos minutos antes avisar en
  // Configuraciones → Sesión (CONFIG.admin_session_warning_minutes). Al
  // llegar ese punto se muestra un aviso con cuenta regresiva y un botón
  // "Seguir conectado" que intenta renovar el acceso sin perder lo que el
  // usuario estaba haciendo.
  let sessionWarnTimer_ = null;
  let sessionTickTimer_ = null;
  const DEFAULT_WARN_MINUTES_ = 10;

  function clearSessionWarning_() {
    if (sessionWarnTimer_) { clearTimeout(sessionWarnTimer_); sessionWarnTimer_ = null; }
    if (sessionTickTimer_) { clearInterval(sessionTickTimer_); sessionTickTimer_ = null; }
    const el = document.getElementById('lta-session-warning');
    if (el) el.remove();
  }

  function fmtCountdown_(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function showExplicitSignIn_() {
    const el = document.getElementById('lta-session-warning');
    if (!el) return;
    el.innerHTML =
      '<span class="flex-1 min-w-0 font-body-sm text-[12.5px]">Confirma tu cuenta para seguir conectado:</span>' +
      '<div id="lta-session-btn" class="shrink-0"></div>';
    window.LTA_AUTH.renderButton(document.getElementById('lta-session-btn'), { type: 'standard', size: 'medium', text: 'continue_with' });
  }

  function attemptSilentRefresh_() {
    const btn = document.getElementById('lta-session-keep');
    if (btn) { btn.disabled = true; btn.textContent = 'Conectando…'; }
    if (!window.google || !window.google.accounts) { showExplicitSignIn_(); return; }
    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment() || notification.isDismissedMoment()) {
        showExplicitSignIn_();
      }
      // Si sí se mostró y el usuario confirma, onCredentialResponse dispara
      // onAuthChange más abajo y eso ya oculta el aviso y reprograma el timer.
    });
  }

  function showSessionWarning_(expMs) {
    if (document.getElementById('lta-session-warning')) return;
    const el = document.createElement('div');
    el.id = 'lta-session-warning';
    el.className = 'fixed bottom-6 left-6 z-[100] max-w-[320px] bg-secondary text-on-secondary rounded-xl shadow-2xl p-3.5 flex items-center gap-3';
    el.innerHTML =
      '<span aria-hidden="true">⏳</span>' +
      '<span class="flex-1 min-w-0 font-body-sm text-body-sm">Tu sesión expira en <b id="lta-session-countdown" class="font-mono">--:--</b></span>' +
      '<button id="lta-session-keep" type="button" class="shrink-0 min-h-[36px] px-3.5 rounded-lg bg-white text-primary font-label-sm text-label-sm font-bold hover:bg-crema-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2">Seguir conectado</button>';
    document.body.appendChild(el);
    document.getElementById('lta-session-keep').addEventListener('click', attemptSilentRefresh_);

    sessionTickTimer_ = setInterval(() => {
      const remain = expMs - Date.now();
      const countdownEl = document.getElementById('lta-session-countdown');
      if (countdownEl) countdownEl.textContent = fmtCountdown_(remain);
      if (remain <= 0) {
        // No forzamos el cierre aquí — la siguiente llamada a Apps Script ya
        // va a fallar sola con el token vencido, y cada página ya muestra ese
        // error. Esto solo quita el aviso para no dejarlo colgado en $0:00.
        clearSessionWarning_();
      }
    }, 1000);
  }

  function scheduleSessionWarning_(profile, warnMinutes) {
    clearSessionWarning_();
    if (!profile || !profile.exp) return;
    const expMs = profile.exp * 1000;
    const warnAtMs = expMs - warnMinutes * 60000;
    const delay = warnAtMs - Date.now();
    if (delay <= 0) {
      showSessionWarning_(expMs);
    } else {
      sessionWarnTimer_ = setTimeout(() => showSessionWarning_(expMs), delay);
    }
  }

  /**
   * Primer login: dispara opts.onSignedIn completo, igual que siempre.
   * Refresco silencioso (tras "Seguir conectado"): dispara solo
   * opts.onTokenRefreshed si la página lo definió — NUNCA vuelve a correr
   * opts.onSignedIn completo, porque varias páginas tienen ahí efectos que
   * no son seguros de repetir (ej. admin-pedidos.js arranca un
   * setInterval de polling sin limpiar el anterior).
   * El aviso de expiración en sí solo se activa si la página pidió
   * opts.watchSessionExpiry — así no cambia nada para las superficies que
   * no lo pidieron (repartidor, portal, analítica, sitio público).
   */
  function handleSignedIn_(idToken, profile, opts, isRefresh) {
    clearSessionWarning_();
    if (opts.keepAliveDays) touchActivity_();
    if (isRefresh) {
      if (opts.onTokenRefreshed) opts.onTokenRefreshed(idToken, profile);
    } else {
      opts.onSignedIn(idToken, profile);
    }
    if (!opts.watchSessionExpiry) return;
    window.LTA_API.callAction('config.read', {}, null)
      .then((data) => Number((data.config || {}).admin_session_warning_minutes) || DEFAULT_WARN_MINUTES_)
      .catch(() => DEFAULT_WARN_MINUTES_)
      .then((minutes) => scheduleSessionWarning_(profile, minutes));
  }

  function showLoginScreen_(container, opts) {
    const wrap = document.createElement('div');
    wrap.className = 'max-w-sm mx-auto text-center flex flex-col items-center gap-4 p-6';
    wrap.innerHTML =
      '<h1 class="font-headline-md text-headline-md text-on-surface">' + (opts.title || 'Acceso restringido') + '</h1>' +
      '<p class="font-body-sm text-body-sm text-on-surface-variant">' + (opts.subtitle || 'Inicia sesión con tu cuenta de Google autorizada.') + '</p>' +
      '<div id="google-signin-btn"></div>' +
      '<p id="auth-error" class="font-body-sm text-body-sm text-error hidden"></p>';
    container.innerHTML = '';
    container.appendChild(wrap);
    window.LTA_AUTH.renderButton(document.getElementById('google-signin-btn'));
  }

  /**
   * Token vencido pero el cliente usó el portal hace menos de
   * opts.keepAliveDays — intenta renovar el acceso con Google sin pedirle
   * nada visible. Si Google no puede renovar en silencio (ej. cerró su
   * sesión de Google en el navegador), cae a la pantalla de login normal.
   * Si sí renueva, onAuthChange (ya registrado en renderGate) dispara
   * handleSignedIn_ con el token fresco y listo.
   */
  function attemptSilentKeepAlive_(container, opts) {
    container.innerHTML = '<div class="max-w-sm mx-auto text-center p-6 font-body-sm text-body-sm text-on-surface-variant">Reconectando…</div>';
    if (!window.google || !window.google.accounts) { showLoginScreen_(container, opts); return; }
    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment() || notification.isDismissedMoment()) {
        showLoginScreen_(container, opts);
      }
    });
  }

  function renderGate(container, opts) {
    const cfg = window.SITE_CONFIG;
    container.innerHTML = '';

    if (!cfg.appsScript.webAppUrl || !cfg.googleClientId) {
      container.innerHTML =
        '<div class="max-w-sm mx-auto text-center flex flex-col gap-3 p-6">' +
        '  <h2 class="font-headline-sm text-headline-sm text-on-surface">Backend aún no configurado</h2>' +
        '  <p class="font-body-sm text-body-sm text-on-surface-variant">Falta desplegar Apps Script y/o el Google Client ID en <code>src/config/site.js</code>. Ver README.md.</p>' +
        '</div>';
      return;
    }

    if (isLocalDev_() && !localStorage.getItem('lta_id_token')) {
      console.info('[LTA] localhost detectado — se salta el login de Google (LTA_AUTH_GATE.signOut() para forzarlo de nuevo). Las llamadas reales a Apps Script seguirán fallando porque el token no está firmado.');
      localStorage.setItem('lta_id_token', buildLocalDevToken_());
    }

    // El init() y el listener van siempre, incluso cuando el token en
    // localStorage todavía es válido — los necesita el aviso de expiración
    // para poder pedirle a Google un token fresco más adelante sin que el
    // usuario tenga que volver a pasar por la pantalla de login.
    let signedInOnce_ = false;
    window.LTA_AUTH.init();
    window.LTA_AUTH.onAuthChange(({ idToken, profile }) => {
      if (!idToken) return;
      localStorage.setItem('lta_id_token', idToken);
      handleSignedIn_(idToken, profile, opts, signedInOnce_);
      signedInOnce_ = true;
    });

    // Sesión persistida en localStorage (no sessionStorage): en PWA/mobile
    // el sistema mata el proceso de la pestaña al mandarla a segundo plano
    // y sessionStorage desaparece con él, aunque el usuario nunca "cerró"
    // nada — eso obligaba a reloguear en cada visita. Sigue vigente hasta
    // que expire el token de Google o el usuario cierre sesión a mano.
    const storedToken = localStorage.getItem('lta_id_token');
    if (storedToken) {
      const profile = decodeJwtPayload_(storedToken);
      const nowSec = Math.floor(Date.now() / 1000);
      if (profile && profile.exp && profile.exp > nowSec) {
        handleSignedIn_(storedToken, profile, opts, false);
        signedInOnce_ = true;
        return;
      }
      // Token vencido: si la página pidió keepAliveDays y el cliente lo usó
      // dentro de esa ventana, intenta renovar en silencio antes de pedirle
      // login de nuevo — si no, se comporta exactamente igual que siempre.
      if (opts.keepAliveDays) {
        const lastActivity = getLastActivity_();
        const idleMs = Date.now() - lastActivity;
        if (lastActivity > 0 && idleMs <= opts.keepAliveDays * 86400000) {
          attemptSilentKeepAlive_(container, opts);
          return;
        }
        localStorage.removeItem(ACTIVITY_KEY_);
      }
      localStorage.removeItem('lta_id_token');
    }

    showLoginScreen_(container, opts);
  }

  function signOut() {
    localStorage.removeItem('lta_id_token');
    localStorage.removeItem(ACTIVITY_KEY_);
    if (window.LTA_AUTH) window.LTA_AUTH.signOut();
    location.reload();
  }

  function wireSignOutButton(el) {
    if (el) el.addEventListener('click', signOut);
  }

  function showUnauthorized(container, message) {
    container.innerHTML =
      '<div class="max-w-sm mx-auto text-center flex flex-col gap-3 p-6">' +
      '  <h2 class="font-headline-sm text-headline-sm text-error">No autorizado</h2>' +
      '  <p class="font-body-sm text-body-sm text-on-surface-variant">' + message + '</p>' +
      '  <button id="btn-signout" class="min-h-[44px] px-4 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md">Cerrar sesión</button>' +
      '</div>';
    wireSignOutButton(document.getElementById('btn-signout'));
  }

  window.LTA_AUTH_GATE = { renderGate, showUnauthorized, signOut, wireSignOutButton };
})();
