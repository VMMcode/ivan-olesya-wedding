'use strict';

/* --- Конверт: видео и переход на совпадающей с референсом фазе --- */
(() => {
  const envelope = document.querySelector('[data-envelope]');
  const page = document.querySelector('.page');
  const video = envelope?.querySelector('[data-envelope-video]');
  const openButton = envelope?.querySelector('[data-envelope-open]');
  const skipButton = envelope?.querySelector('[data-envelope-skip]');
  if (!envelope || !page || !video || !openButton || !skipButton) return;
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const theme = document.querySelector('meta[name="theme-color"]');
  const scrollY = window.scrollY;
  let opening = false;
  let leaving = false;
  let keyboardOpening = false;
  let watchdog;
  let finishTimer;
  let mp4Fallback = false;
  let playVersion = 0;
  let lastTime = 0;
  let audioSession;
  let previousAudioType;
  // Референс: кадр 144 (6 с); наш обрезанный ролик: кадр 61 (2.542 с).
  const revealAt = 61 / 24;
  let progressFrame;
  const hasVideoFrames = typeof video.requestVideoFrameCallback === 'function';

  function cancelProgress() {
    if (progressFrame === undefined) return;
    if (hasVideoFrames) video.cancelVideoFrameCallback(progressFrame);
    else window.cancelAnimationFrame(progressFrame);
    progressFrame = undefined;
  }

  function watchProgress() {
    if (!opening || leaving) return;
    if (hasVideoFrames) {
      progressFrame = video.requestVideoFrameCallback((now, frame) => {
        progressFrame = undefined;
        if (leaving) return;
        if (frame.mediaTime >= revealAt) reveal();
        else watchProgress();
      });
    } else {
      progressFrame = window.requestAnimationFrame(() => {
        progressFrame = undefined;
        if (leaving) return;
        if (video.currentTime >= revealAt) reveal();
        else watchProgress();
      });
    }
  }


  function muteVideo() {
    video.defaultMuted = true;
    video.muted = true;
    video.setAttribute('muted', '');
    try { video.volume = 0; } catch { /* iOS управляет громкостью системно. */ }
  }

  function mixWithBackgroundAudio() {
    // Best effort: поддержка AudioSession зависит от версии Safari.
    try {
      const session = navigator.audioSession;
      if (!session) return;
      const previous = session.type;
      session.type = 'ambient';
      audioSession = session;
      previousAudioType = previous;
    } catch { /* Видео остаётся muted, даже если API недоступен. */ }
  }

  function finish() {
    if (envelope.hidden) return;
    window.clearTimeout(finishTimer);
    video.pause();
    try {
      if (audioSession?.type === 'ambient') audioSession.type = previousAudioType;
    } catch { /* Не блокируем открытие приглашения из-за AudioSession. */ }
    envelope.hidden = true;
    page.inert = false;
    page.removeAttribute('aria-hidden');
    root.classList.remove('is-envelope-open', 'is-invitation-revealing');
    root.style.removeProperty('--envelope-scrollbar-width');
    root.style.setProperty('scroll-behavior', 'auto');
    window.scrollTo(0, scrollY);
    root.style.removeProperty('scroll-behavior');
    if (theme) theme.setAttribute('content', '#fef6ea');
    if (keyboardOpening) document.getElementById('hero-title')?.focus({ preventScroll: true });
  }

  function reveal() {
    if (leaving) return;
    leaving = true;
    cancelProgress();
    window.clearTimeout(watchdog);
    root.classList.add('is-invitation-revealing');
    envelope.classList.add('is-leaving');
    document.dispatchEvent(new Event('invitation:reveal'));
    if (motion.matches) finish();
    else finishTimer = window.setTimeout(finish, 1300);
  }

  function armWatchdog(delay = 8000) {
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(reveal, delay);
  }

  function fallbackToMp4() {
    if (leaving) return;
    // При ошибке поддерживаемого WebM явно пробуем MP4 один раз.
    if (mp4Fallback || /\.mp4(?:[?#]|$)/i.test(video.currentSrc)) {
      if (opening) reveal();
      return;
    }
    mp4Fallback = true;
    cancelProgress();
    ++playVersion;
    lastTime = 0;
    muteVideo();
    video.src = video.dataset.envelopeMp4;
    video.load();
    if (opening) {
      armWatchdog(12000);
      playVideo();
    }
  }

  function playVideo() {
    cancelProgress();
    watchProgress();
    const version = ++playVersion;
    const failed = error => {
      if (leaving || version !== playVersion) return;
      if (error?.name === 'NotSupportedError') fallbackToMp4();
      else reveal();
    };
    muteVideo();
    try {
      const playback = video.play();
      if (playback) playback.catch(failed);
    } catch (error) { failed(error); }
  }

  openButton.addEventListener('click', event => {
    if (opening || leaving) return;
    opening = true;
    keyboardOpening = event.detail === 0;
    openButton.disabled = true;
    skipButton.hidden = false;
    if (keyboardOpening) skipButton.focus({ preventScroll: true });
    if (motion.matches) return reveal();
    mixWithBackgroundAudio();
    armWatchdog(12000);
    if (video.error) fallbackToMp4();
    else playVideo();
  });
  video.addEventListener('playing', () => { if (opening && !leaving) armWatchdog(); });
  video.addEventListener('timeupdate', () => {
    if (!opening || leaving || video.currentTime <= lastTime) return;
    lastTime = video.currentTime;
    armWatchdog();
  });
  // ended — запасной путь; основной переход привязан к показанному кадру.
  video.addEventListener('ended', () => { if (opening) reveal(); });
  video.addEventListener('error', fallbackToMp4);
  skipButton.addEventListener('click', reveal);
  envelope.addEventListener('transitionend', event => {
    if (leaving && event.target === envelope && event.propertyName === 'opacity') finish();
  });
  envelope.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
  envelope.addEventListener('wheel', event => event.preventDefault(), { passive: false });
  envelope.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); keyboardOpening = true; reveal(); }
    if (event.key === 'Tab') {
      event.preventDefault();
      (opening ? skipButton : openButton).focus({ preventScroll: true });
    }
  });
  motion.addEventListener('change', () => { if (motion.matches && opening) reveal(); });
  muteVideo();
  if (!window.CSS?.supports('scrollbar-gutter: stable')) {
    root.style.setProperty('--envelope-scrollbar-width', `${Math.max(0, window.innerWidth - root.clientWidth)}px`);
  }
  page.inert = true;
  page.setAttribute('aria-hidden', 'true');
  if (theme) theme.setAttribute('content', '#631318');
  root.classList.add('is-envelope-open');
  envelope.hidden = false;
})();


/* ===== Программа дня: активный пункт и его неподвижная точка ===== */
(() => {
  const section = document.querySelector('[data-timeline]');
  if (!section) return;
  const list = section.querySelector('.timeline__list');
  const items = [...section.querySelectorAll('[data-timeline-item]')];
  const svg = section.querySelector('[data-timeline-svg]');
  if (!list || !items.length || !svg) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let centers = [];
  let frame = 0;
  let activeIndex = -1;

  function render() {
    frame = 0;
    if (!centers.length) return;
    const center = window.scrollY + window.innerHeight / 2;
    let nearest = 0;
    centers.forEach((value, i) => {
      if (Math.abs(value - center) < Math.abs(centers[nearest] - center)) nearest = i;
    });
    if (nearest !== activeIndex) {
      if (activeIndex >= 0) items[activeIndex].classList.remove('is-active');
      items[nearest].classList.add('is-active');
      activeIndex = nearest;
    }
    section.classList.toggle('is-timing-ready', !reducedMotion.matches);
  }

  function measure() {
    centers = items.map(item => {
      const rect = item.getBoundingClientRect();
      return rect.top + window.scrollY + rect.height / 2;
    });
    const body = list.getBoundingClientRect();
    svg.style.top = `${centers[0] - window.scrollY - body.top}px`;
    svg.style.height = `${Math.max(1, centers.at(-1) - centers[0])}px`;
    render();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  reducedMotion.addEventListener('change', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(list);
  if (document.fonts) document.fonts.ready.then(measure);
  window.addEventListener('load', measure, { once: true });
  measure();
})();

/* ===== Дресс-код: палитра выплывает из-за девушки один раз ===== */
(() => {
  const scene = document.querySelector('[data-dresscode-scene]');
  if (!scene) return;
  const girl = scene.querySelector('.dresscode__girl');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!girl || reducedMotion.matches || !('IntersectionObserver' in window)) return;
  let observer;

  function prepare() {
    if (reducedMotion.matches || !girl.naturalWidth) return;
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      scene.classList.add('is-visible');
      observer.disconnect();
    }, { threshold: 0.25, rootMargin: '0px 0px -10% 0px' });
    scene.classList.add('is-palette-ready');
    observer.observe(scene);
  }

  // Собираем палитру за фигурой только после успешной загрузки девушки.
  if (girl.complete) prepare();
  else girl.addEventListener('load', prepare, { once: true });

  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) return;
    observer?.disconnect();
    scene.classList.remove('is-palette-ready');
  });
})();

/* ===== Анкета: Nice Select 2 для выбора напитка ===== */
(() => {
  const select = document.querySelector('#rsvp-drink');
  if (!select || !window.NiceSelect) return;
  const instance = window.NiceSelect.bind(select, {
    searchable: false,
    placeholder: 'Выберите напиток',
  });
  select.parentElement.classList.add('is-enhanced');

  function sync() {
    instance.dropdown.classList.toggle('is-placeholder', !select.value);
    instance.dropdown.setAttribute('aria-labelledby', 'rsvp-drink-label');
  }

  select.addEventListener('change', sync);
  select.addEventListener('invalid', event => {
    event.preventDefault();
    instance.dropdown.focus();
    if (!instance.dropdown.classList.contains('open')) instance.dropdown.click();
  });
  document.querySelector('label[for="rsvp-drink"]').addEventListener('click', event => {
    event.preventDefault();
    instance.dropdown.focus();
    if (!instance.dropdown.classList.contains('open')) instance.dropdown.click();
  });
  select.form.addEventListener('reset', () => {
    queueMicrotask(() => { instance.update(); sync(); });
  });
  sync();
})();

/* ===== Отсчёт до сбора гостей: 27 февраля 2027, 11:30 МСК ===== */
(() => {
  const section = document.querySelector('[data-countdown]');
  if (!section) return;
  const target = Date.parse(section.dataset.weddingDatetime);
  if (!Number.isFinite(target)) return;
  const keys = ['days', 'hours', 'minutes', 'seconds'];
  const fields = keys.map(key => ({
    value: section.querySelector(`[data-countdown-value="${key}"]`),
    label: section.querySelector(`[data-countdown-label="${key}"]`),
  }));
  if (fields.some(field => !field.value || !field.label)) return;
  const forms = [
    ['день', 'дня', 'дней'],
    ['час', 'часа', 'часов'],
    ['минута', 'минуты', 'минут'],
    ['секунда', 'секунды', 'секунд'],
  ];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let interval;

  function plural(value, words) {
    const lastTwo = value % 100;
    if (lastTwo >= 11 && lastTwo <= 14) return words[2];
    const last = value % 10;
    return words[last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
  }

  function render(animate = true) {
    // Всегда считаем от реального времени, включая возврат из фоновой вкладки.
    const remaining = Math.max(0, Math.ceil((target - Date.now()) / 1000));
    const values = [
      Math.floor(remaining / 86400),
      Math.floor(remaining / 3600) % 24,
      Math.floor(remaining / 60) % 60,
      remaining % 60,
    ];
    fields.forEach((field, index) => {
      const text = String(values[index]).padStart(2, '0');
      if (!field.digits || field.digits.length !== text.length) {
        field.digits = [...text].map(character => {
          const digit = document.createElement('span');
          digit.className = 'countdown__digit';
          digit.textContent = character;
          return digit;
        });
        field.value.replaceChildren(...field.digits);
      }
      field.digits.forEach((digit, position) => {
        if (digit.textContent === text[position]) return;
        digit.textContent = text[position];
        digit.classList.remove('is-tick');
        if (animate && !reducedMotion.matches) {
          void digit.offsetWidth; // Перезапуск только изменившегося разряда.
          digit.classList.add('is-tick');
        }
      });
      const label = plural(values[index], forms[index]);
      if (field.label.textContent !== label) field.label.textContent = label;
    });
    if (remaining === 0) clearInterval(interval);
  }

  render(false);
  if (target > Date.now()) interval = setInterval(render, 1000);
  window.addEventListener('pageshow', () => render(false));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render(false);
  });
})();
