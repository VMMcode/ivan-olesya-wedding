'use strict';

/* --- Музыка: запуск HTML audio жестом, плавный повтор при доступном Web Audio --- */
const invitationMusic = (() => {
  const music = document.querySelector('[data-music]');
  const sound = document.querySelector('[data-sound]');
  if (!music || !sound) return null;
  let context;
  let buffer;
  let loading;
  let wanted = false;
  let native = false;
  let started = false;
  let nextStart = 0;
  let fade = 4;

  function playbackSession() {
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch { /* На старых iOS API отсутствует; HTML audio остаётся доступен. */ }
  }

  function updateSound() {
    const playing = started && !native
      ? wanted && context?.state === 'running'
      : !music.paused && !music.error;
    sound.setAttribute('aria-pressed', String(Boolean(playing)));
    sound.title = playing ? 'Выключить музыку' : 'Включить музыку';
  }

  function mediaPlay() {
    try {
      music.play().catch(() => {
        // Если Web Audio уже играет, отказ запасного элемента не мешает ему.
        if (!started || native) wanted = false;
        updateSound();
      });
    } catch { updateSound(); }
  }

  function nativePlay() {
    native = true;
    if (context && context.state !== 'closed') context.close().catch(() => {});
    if (wanted && music.paused) mediaPlay();
    updateSound();
  }

  function schedule(start, first, offset = 0) {
    const source = context.createBufferSource();
    const gain = context.createGain();
    const remaining = buffer.duration - offset;
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(context.destination);
    gain.gain.setValueAtTime(first ? 1 : 0, start);
    if (!first) gain.gain.linearRampToValueAtTime(1, start + fade);
    gain.gain.setValueAtTime(1, start + remaining - fade);
    gain.gain.linearRampToValueAtTime(0, start + remaining);
    source.onended = () => { source.disconnect(); gain.disconnect(); fillSchedule(); };
    source.start(start, offset);
    source.stop(start + remaining);
    nextStart = start + remaining - fade;
  }

  function fillSchedule() {
    if (!buffer || !started || native) return;
    while (nextStart < context.currentTime + 120) schedule(nextStart, false);
  }

  function startGraph() {
    if (!wanted || native || started || !buffer) return;
    if (context.state !== 'running') return nativePlay();
    // Продолжаем с позиции HTML audio, не перезапускаем тихое вступление.
    const offset = music.currentTime || 0;
    if (offset >= buffer.duration - fade) return nativePlay();
    schedule(context.currentTime + 0.01, true, offset);
    started = true;
    fillSchedule();
    music.pause();
    updateSound();
  }

  function play() {
    wanted = true;
    playbackSession();
    // Важно для Safari: настоящий media.play() прямо внутри жеста,
    // а не после fetch/decodeAudioData, когда разрешение жеста уже потеряно.
    if (!started || native) mediaPlay();
    if (native) return;
    try {
      if (!context) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return nativePlay();
        context = new AudioContext();
        context.addEventListener('statechange', updateSound);
        // Разблокировка Web Audio в том же жесте, до загрузки файла.
        const unlock = context.createBufferSource();
        unlock.buffer = context.createBuffer(1, 1, context.sampleRate);
        unlock.connect(context.destination);
        unlock.onended = () => unlock.disconnect();
        unlock.start();
      }
      context.resume().then(() => {
        if (!wanted) return;
        if (context.state !== 'running') return nativePlay();
        startGraph();
        updateSound();
      }).catch(nativePlay);
      if (!loading) {
        loading = fetch(music.currentSrc || music.src)
          .then(response => {
            if (!response.ok) throw new Error('Audio unavailable');
            return response.arrayBuffer();
          })
          .then(bytes => native ? null : context.decodeAudioData(bytes))
          .then(decoded => {
            if (native) return;
            if (!decoded || !Number.isFinite(decoded.duration) || decoded.duration < 1) throw new Error('Invalid audio');
            buffer = decoded;
            fade = Math.min(4, buffer.duration / 4);
            startGraph();
          })
          .catch(nativePlay);
      }
    } catch { nativePlay(); }
    updateSound();
  }

  function recover() {
    if (!wanted) return;
    playbackSession();
    if (native || !started) {
      if (music.paused) mediaPlay();
    } else if (context.state !== 'running') {
      context.resume().then(updateSound).catch(updateSound);
    }
  }

  sound.addEventListener('click', () => {
    const interrupted = started && !native
      ? context.state !== 'running'
      : music.paused;
    if (!wanted || interrupted) return play();
    wanted = false;
    music.pause();
    if (context && !native) context.suspend().then(updateSound).catch(updateSound);
    updateSound();
  });
  music.addEventListener('playing', updateSound);
  music.addEventListener('pause', updateSound);
  music.addEventListener('error', updateSound);
  document.addEventListener('invitation:opened', recover);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recover(); });
  sound.hidden = false;
  updateSound();
  return { play };
})();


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
    document.dispatchEvent(new Event('invitation:opened'));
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
    invitationMusic?.play();
    keyboardOpening = event.detail === 0;
    openButton.disabled = true;
    skipButton.hidden = false;
    if (keyboardOpening) skipButton.focus({ preventScroll: true });
    if (motion.matches) return reveal();
    // При собственной музыке не переключаем общую аудиосессию в ambient.
    if (!invitationMusic) mixWithBackgroundAudio();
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


/* ===== Программа дня: центральная колонка и спокойная смена активности ===== */
(() => {
  const section = document.querySelector('[data-timeline]');
  if (!section) return;
  const list = section.querySelector('.timeline__list');
  const items = [...section.querySelectorAll('[data-timeline-item]')];
  if (!list || !items.length) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let centers = [];
  let frame = 0;
  let activeIndex = -1;
  let settleTimer = 0;
  let fastUntil = 0;
  let lastScrollY = window.scrollY;
  let lastScrollAt = performance.now();

  function render(force = false) {
    frame = 0;
    if (!centers.length) return;
    section.classList.toggle('is-timing-ready', !reducedMotion.matches);
    // Во время быстрого свайпа не перебираем промежуточные пункты.
    if (!force && performance.now() < fastUntil) return;
    const center = window.scrollY + window.innerHeight / 2;
    let nearest = 0;
    centers.forEach((value, i) => {
      if (Math.abs(value - center) < Math.abs(centers[nearest] - center)) nearest = i;
    });
    // Небольшая зона удержания не даёт активности дрожать у границы двух пунктов.
    if (!force && activeIndex >= 0 && Math.abs(nearest - activeIndex) === 1) {
      const middle = (centers[activeIndex] + centers[nearest]) / 2;
      const band = Math.min(24, Math.abs(centers[nearest] - centers[activeIndex]) * .12);
      if (nearest > activeIndex ? center < middle + band : center > middle - band) nearest = activeIndex;
    }
    if (nearest !== activeIndex) {
      if (activeIndex >= 0) items[activeIndex].classList.remove('is-active');
      items[nearest].classList.add('is-active');
      activeIndex = nearest;
    }
  }

  function measure() {
    centers = items.map(item => {
      const rect = item.getBoundingClientRect();
      return rect.top + window.scrollY + rect.height / 2;
    });
    render(true);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => render());
  }

  function onScroll() {
    const now = performance.now();
    const distance = Math.abs(window.scrollY - lastScrollY);
    const elapsed = Math.max(1, now - lastScrollAt);
    lastScrollY = window.scrollY;
    lastScrollAt = now;
    if (!reducedMotion.matches && distance > 2 && distance / elapsed > .6) {
      fastUntil = now + 120;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => { fastUntil = 0; schedule(); }, 120);
    }
    schedule();
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  reducedMotion.addEventListener('change', () => render(true));
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(list);
  if (document.fonts) document.fonts.ready.then(measure);
  window.addEventListener('load', measure, { once: true });
  measure();
})();

/* ===== Дресс-код: палитра выплывает из-за девушки один раз ===== */
(() => {
  document.querySelectorAll('[data-dresscode-scene]').forEach(scene => {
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
  });
})();

/* ===== Анкета: дополнительные вопросы зависят от присутствия ===== */
(() => {
  const select = document.querySelector('#rsvp-drink');
  if (!select) return;
  const form = select.form;
  const dependents = form.querySelectorAll('[data-attendance-dependent]');
  const instance = window.NiceSelect?.bind(select, {
    searchable: false,
    placeholder: 'Выберите напиток',
  });
  if (instance) select.parentElement.classList.add('is-enhanced');

  function sync() {
    if (!instance) return;
    instance.dropdown.classList.toggle('is-placeholder', !select.value);
    instance.dropdown.querySelector('.current').textContent = select.value
      ? select.selectedOptions[0].textContent
      : 'Выберите напиток';
    instance.dropdown.classList.toggle('disabled', select.disabled);
    instance.dropdown.setAttribute('aria-labelledby', 'rsvp-drink-label');
    instance.dropdown.setAttribute('aria-disabled', String(select.disabled));
    instance.dropdown.tabIndex = select.disabled ? -1 : 0;
  }
  function syncAttendance() {
    const declined = form.querySelector('[name="attendance"]:checked')?.value === 'no';
    dependents.forEach(dependent => {
      dependent.disabled = declined;
      dependent.classList.toggle('is-muted', declined);
      dependent.setAttribute('aria-disabled', String(declined));
      dependent.querySelectorAll('[name="hasChildren"]').forEach(input => {
        input.required = !declined;
      });
    });
    select.disabled = declined;
    select.required = !declined;
    if (instance) instance.update();
    sync();
  }
  function openDropdown(event) {
    if (!instance) return;
    event.preventDefault();
    if (select.disabled) return;
    instance.dropdown.focus();
    if (!instance.dropdown.classList.contains('open')) instance.dropdown.click();
  }
  select.addEventListener('change', sync);
  select.addEventListener('invalid', openDropdown);
  document.querySelector('label[for="rsvp-drink"]').addEventListener('click', openDropdown);
  form.addEventListener('change', event => {
    if (event.target.name === 'attendance') syncAttendance();
  });
  form.addEventListener('reset', () => queueMicrotask(syncAttendance));
  syncAttendance();
})();

/* ===== Анкета: отправка через Vercel в Google Таблицу ===== */
(() => {
  const form = document.querySelector('[data-rsvp-form]');
  if (!form) return;
  const button = form.querySelector('[type="submit"]');
  const status = form.querySelector('[data-rsvp-status]');
  const nameField = form.elements.namedItem('name');
  let pending = false;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    nameField.value = nameField.value.trim();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const attendance = data.get('attendance');
    const payload = {
      name: data.get('name'),
      attendance,
      drink: attendance === 'yes' ? data.get('drink') : '',
      companionNames: attendance === 'yes' ? (data.get('companionNames') || '').trim() : '',
      hasChildren: attendance === 'yes' ? data.get('hasChildren') : null,
    };
    pending = true;
    form.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Отправляем…';
    status.textContent = '';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(18000),
      });
      const result = await response.json();
      if (!response.ok || result?.ok !== true) throw new Error('Save not confirmed');
      form.reset();
      status.textContent = 'Спасибо! Ваш ответ сохранён. Иван и Олеся будут рады его получить.';
    } catch {
      // Поля сохраняются, чтобы гость мог повторить отправку.
      status.textContent = 'Не удалось подтвердить сохранение ответа. Пожалуйста, попробуйте ещё раз чуть позже.';
    } finally {
      pending = false;
      form.removeAttribute('aria-busy');
      button.removeAttribute('aria-disabled');
      button.textContent = 'Отправить ответ';
    }
  });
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
