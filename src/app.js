import './styles.css';
import { SpaceScene } from './scene.js';
import {
  catalogMission, displayEarthName, earthState, escapeHTML, fetchLiveSSC, formatAu, formatBeijing,
  formatClock, formatDistanceKm, loadJSON, pointAt, sourceURL, timeInRange, trajectoryRange,
} from './data.js';
import {
  renderDSN, renderLaunches, renderMissionDetail, renderViewOverview,
  renderWeather, updateCountdowns,
} from './views.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const viewMeta = {
  solar: { eyebrow: 'HELIOCENTRIC / HGI', title: '太阳系', description: '深空任务日心位置 · 距离采用对数压缩', source: 'NASA HAPI · NASA JPL Horizons · NASA SSC · CelesTrak' },
  earth: { eyebrow: 'GEOCENTRIC / TEME + GSE', title: '地球轨道', description: '空间站 TLE 推算与 SSC 近地星历 · 轨道半径按真实比例', source: 'CelesTrak GP · NASA SSC' },
  dsn: { eyebrow: 'DEEP SPACE NETWORK / LINK STATUS', title: '深空网络', description: '天线、目标、距离与往返光行时', source: 'NASA DSN Now' },
  weather: { eyebrow: 'SOLAR WIND / DAILY INDICES', title: '空间天气', description: '太阳风分钟级记录与每日环境指数', source: 'NOAA SWPC · 国家空间科学中心 SEPC' },
  launches: { eyebrow: 'LAUNCH LIBRARY 2 / FUTURE NET', title: '发射计划', description: '未来发射任务与状态', source: 'Launch Library 2' },
};

const state = {
  view: 'solar',
  filter: 'all',
  query: '',
  selectedId: null,
  selectedMission: null,
  selectedPoint: null,
  timeOffset: 0,
  baseTime: Date.now(),
  scale: 'log',
  missionData: { generated_at: null, missions: [], earth_position: null },
  catalog: { catalog: [] },
  earth: { objects: [] },
  dsn: { dishes: [] },
  weather: { samples: [] },
  spaceEnvironment: { records: [] },
  launches: { launches: [] },
  manifest: { statuses: {} },
  sources: [],
  extraMissions: [],
};

let scene;
let toastTimer;

const dsnCodes = { voyager1: 'VGR1', voyager2: 'VGR2', juno: 'JNO', newhorizons: 'NHPC', psp: 'PSP', maven: 'MAV', solarorbiter: 'SOLO', juice: 'JUICE', bepicolombo: 'BEPI', psyche: 'PSYCHE' };

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 3600);
}

function earthTargets() {
  return state.earth.objects.map((object) => ({
    id: `norad-${object.NORAD_CAT_ID}`,
    name: displayEarthName(object.OBJECT_NAME),
    code: object.OBJECT_NAME,
    agency: 'CelesTrak GP',
    category: 'earth-gp',
    source: 'CelesTrak',
    color: object.OBJECT_NAME.includes('ISS') ? '#77e4f4' : object.OBJECT_NAME.includes('CSS') ? '#ffc46b' : '#8aa8b8',
    description: '由 OMM 轨道根数实时推算；根数时刻不等于当前采样时刻。',
    object,
    trajectory: [],
  }));
}

function allTargets(includeCatalog = false) {
  const hasIssTle = state.earth.objects.some((object) => Number(object.NORAD_CAT_ID) === 25544);
  const missions = state.missionData.missions.filter((mission) => !(hasIssTle && mission.id === 'iss'));
  const targets = [...missions, ...state.extraMissions, ...earthTargets()];
  if (!includeCatalog) return targets;
  const known = new Set(targets.map((target) => target.id));
  return [...targets, ...state.catalog.catalog.filter((item) => !known.has(item.id)).map(catalogMission)];
}

function findTarget(id) {
  return allTargets(true).find((target) => target.id === id) ?? null;
}

function selectedTime() {
  return new Date(state.baseTime + state.timeOffset * 3600000);
}

function targetPoint(target, time = selectedTime()) {
  if (!target) return null;
  if (target.category === 'earth-gp') return earthState(target.object, time);
  return pointAt(target.trajectory, time);
}

function targetDistance(target, point) {
  if (point?.radius_au != null) return formatAu(point.radius_au);
  if (point?.radius_km != null) return formatDistanceKm(point.radius_km);
  if (point?.position_km) return formatDistanceKm(Math.hypot(...point.position_km));
  return '无快照';
}

function missionSymbol() {
  return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"></circle><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-35 12 12)"></ellipse></svg>';
}

function renderMissionList() {
  const query = state.query.trim().toLowerCase();
  let targets = allTargets(Boolean(query));
  if (query) targets = targets.filter((target) => `${target.name} ${target.code} ${target.id}`.toLowerCase().includes(query));
  if (state.filter === 'deep') targets = targets.filter((target) => target.category === 'deep');
  if (state.filter === 'earth') targets = targets.filter((target) => target.category === 'earth' || target.category === 'earth-gp');
  const groups = [
    ['深空任务', targets.filter((target) => target.category === 'deep')],
    ['地球轨道', targets.filter((target) => target.category === 'earth' || target.category === 'earth-gp')],
    ['SSC 目录', targets.filter((target) => target.category === 'catalog')],
  ].filter(([, items]) => items.length);
  $('#catalog-count').textContent = `${state.catalog.catalog.length} 个可查`;
  if (!groups.length) {
    $('#mission-list').innerHTML = '<div class="empty-list">没有匹配的目标。<br>可尝试英文名、任务代号或 NORAD 编号。</div>';
    return;
  }
  $('#mission-list').innerHTML = groups.map(([title, items]) => `<div class="mission-group-title">${title} · ${items.length}</div>${items.map((target) => {
    const point = targetPoint(target);
    return `<button class="mission-item ${target.id === state.selectedId ? 'active' : ''}" data-target="${escapeHTML(target.id)}" style="--mission-color:${target.color}"><span class="mission-symbol">${missionSymbol()}</span><span class="mission-copy"><strong>${escapeHTML(target.name)}</strong><small>${escapeHTML(target.code)}${target.status === 'ended' ? ' · 已结束' : ''}</small></span><span class="mission-distance">${escapeHTML(targetDistance(target, point))}</span></button>`;
  }).join('')}`).join('');
  $$('#mission-list [data-target]').forEach((button) => button.addEventListener('click', () => selectTarget(button.dataset.target)));
}

function dsnForMission(mission) {
  if (mission?.status === 'ended') return null;
  const code = dsnCodes[mission?.id];
  if (!code) return null;
  for (const dish of state.dsn.dishes) {
    const target = dish.targets.find((item) => item.code === code);
    if (target) return { ...target, dish };
  }
  return null;
}

// 超过一小时就不给数：拿不同时刻的两个矢量作差，算出来的距离谁也对不上。
function modelRangeFor(mission, point) {
  const earth = state.missionData.earth_position;
  if (!dsnCodes[mission?.id] || mission?.status === 'ended') return null;
  if (point?.coordinate_frame !== 'HGI' || !Array.isArray(point.position_au) || !Array.isArray(earth?.position_au)) return null;
  const span = Math.abs(Date.parse(point.sample_time) - Date.parse(earth.sample_time));
  if (!Number.isFinite(span) || span > 3600000) return null;
  const km = Math.hypot(
    point.position_au[0] - earth.position_au[0],
    point.position_au[1] - earth.position_au[1],
    point.position_au[2] - earth.position_au[2],
  ) * 149597870.7;
  return Number.isFinite(km) ? { distance_km: km } : null;
}

function updateDetailToggle() {
  const open = $('#detail-panel').classList.contains('has-selection') || $('#detail-panel').classList.contains('open');
  $('#detail-toggle').setAttribute('aria-expanded', String(open));
  $('#detail-toggle').setAttribute('aria-label', open ? '关闭详情' : '打开详情');
}

function setDetailOpen(open) {
  $('#detail-panel').classList.toggle('open', open);
  updateDetailToggle();
}

function closeDetail() {
  $('#detail-panel').classList.remove('has-selection', 'open');
  updateDetailToggle();
}

function renderDetail() {
  const target = state.selectedMission;
  if (['dsn', 'weather', 'launches'].includes(state.view)) {
    $('#detail-content').innerHTML = renderViewOverview(state.view, state);
    $('#detail-panel').classList.remove('has-selection');
    updateDetailToggle();
    return;
  }
  state.selectedPoint = targetPoint(target);
  const dsn = dsnForMission(target);
  $('#detail-content').innerHTML = renderMissionDetail(target, state.selectedPoint, {
    dsn, model: dsn ? null : modelRangeFor(target, state.selectedPoint),
  });
  $('#detail-panel').classList.toggle('has-selection', Boolean(target));
  updateDetailToggle();
}

async function selectTarget(id, options = {}) {
  const target = findTarget(id);
  if (!target) return;
  state.selectedId = id;
  state.selectedMission = target;
  if (target.category === 'deep') switchView('solar');
  else if (target.category !== 'catalog') switchView('earth');
  else {
    switchView('earth');
    target.warning = '正在从 NASA SSC 按需读取星历…';
    renderDetail();
    try {
      const trajectory = await fetchLiveSSC(target.id, selectedTime(), 30);
      target.trajectory = trajectory;
      target.position = pointAt(trajectory, Date.now());
      target.fetched_at = new Date().toISOString();
      target.warning = trajectory.length ? null : 'SSC 当前没有返回可解析的位置记录。';
      if (!state.extraMissions.includes(target)) state.extraMissions.push(target);
      scene?.setEarthData(state.earth.objects, [...state.missionData.missions, ...state.extraMissions]);
      if (state.selectedId === id) syncTimelineRange(true);
    } catch (error) {
      target.warning = `按需读取失败：${error.message}`;
    }
  }
  scene?.setSelected(id);
  scene?.updateTime(selectedTime());
  renderMissionList();
  renderDetail();
  $('.workspace').classList.remove('mobile-rail-open');
  if (!options.initial) history.replaceState(null, '', `#${encodeURIComponent(id)}`);
}

function switchView(view) {
  if (!viewMeta[view]) return;
  state.view = view;
  $$('.view-tab').forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const meta = viewMeta[view];
  $('#view-eyebrow').textContent = meta.eyebrow;
  $('#view-title').textContent = meta.title;
  $('#view-description').textContent = view === 'solar' && state.scale === 'linear' ? '深空任务日心位置 · 线性距离，内太阳系目标会靠近中心' : meta.description;
  $('#footer-source').textContent = meta.source;
  const dataMode = !['solar', 'earth'].includes(view);
  $('.workspace').classList.toggle('data-mode', dataMode);
  $('.scene-container').classList.toggle('data-active', dataMode);
  $('#space-canvas').style.opacity = dataMode ? '.16' : '1';
  $('#timeline').hidden = dataMode;
  $('#scale-legend').hidden = dataMode;
  $('#scale-button').hidden = view !== 'solar';
  $('#focus-button').hidden = dataMode;
  $('#reset-camera').hidden = dataMode;
  $('#data-view').hidden = !dataMode;
  if (dataMode) {
    if (view === 'dsn') $('#data-view').innerHTML = renderDSN(state.dsn);
    if (view === 'weather') {
      $('#data-view').innerHTML = renderWeather(state.weather, state.spaceEnvironment);
    }
    if (view === 'launches') $('#data-view').innerHTML = renderLaunches(state.launches);
    scene?.setMode('data');
    $('#visible-count').textContent = view === 'dsn' ? `${state.dsn.dishes.filter((dish) => dish.targets.length).length} 站` : view === 'weather' ? `${state.weather.samples.length} 条` : `${state.launches.launches.length} 次`;
  } else {
    scene?.setMode(view);
    syncTimelineRange(false);
    $('#visible-count').textContent = view === 'solar' ? `${state.missionData.missions.filter((mission) => mission.category === 'deep' && mission.trajectory.length).length} 艘` : `${state.earth.objects.length + state.missionData.missions.filter((mission) => mission.category === 'earth' && mission.id !== 'iss' && mission.trajectory.length).length} 个`;
  }
  renderMissionList();
  renderDetail();
}

function timelineBounds() {
  const hour = 3600000;
  const range = trajectoryRange(state.selectedMission);
  if (!range) return { min: -24, max: 24, start: state.baseTime - 24 * hour, end: state.baseTime + 24 * hour, range: null };
  return {
    min: Math.ceil((range.start - state.baseTime) / hour * 4) / 4,
    max: Math.floor((range.end - state.baseTime) / hour * 4) / 4,
    start: new Date(range.start),
    end: new Date(range.end),
    range,
  };
}

function syncTimelineRange(force = false) {
  const bounds = timelineBounds();
  const slider = $('#time-slider');
  slider.min = String(bounds.min);
  slider.max = String(Math.max(bounds.min + 0.25, bounds.max));
  $('#timeline-min-label').textContent = formatBeijing(bounds.start);
  $('#timeline-max-label').textContent = formatBeijing(bounds.end);
  $('#timeline-center-label').textContent = state.selectedMission?.status === 'ended' ? '最后轨道' : bounds.min <= 0 && bounds.max >= 0 ? '当前' : '数据范围';
  const stale = bounds.range && !timeInRange(bounds.range, new Date());
  const duration = (bounds.end - bounds.start) / 3600000;
  $('#timeline-range').textContent = state.selectedMission?.status === 'ended'
    ? '任务已结束 · 最后公开预测轨道'
    : bounds.range
      ? stale ? `星历已过期 · ${duration.toFixed(1)} 小时` : `星历覆盖 ${duration.toFixed(1)} 小时`
      : state.selectedMission?.category === 'earth-gp' ? 'TLE 推算 · ±24 小时' : '±24 小时';
  const next = Math.max(bounds.min, Math.min(bounds.max, state.timeOffset));
  if (force || next !== state.timeOffset) updateTimeline(next);
  else slider.value = String(next);
}

function updateTimeline(value) {
  const bounds = timelineBounds();
  state.timeOffset = Math.max(bounds.min, Math.min(bounds.max, Number(value)));
  $('#time-slider').value = String(state.timeOffset);
  const time = selectedTime();
  const range = trajectoryRange(state.selectedMission);
  const stale = range && !timeInRange(range, new Date());
  const label = state.selectedMission?.status === 'ended' ? '最后预测轨道' : stale ? '数据已过期' : time.getTime() > Date.now() ? '预测' : state.timeOffset === 0 ? '当前' : '历史';
  $('#timeline-time').textContent = `${formatBeijing(time, true)} · ${label}`;
  scene?.updateTime(time);
  if (state.selectedMission) {
    state.selectedPoint = targetPoint(state.selectedMission, time);
    renderDetail();
  }
  renderMissionList();
}

function resetTime() {
  state.baseTime = Date.now();
  state.timeOffset = 0;
  syncTimelineRange(true);
}

function renderSources() {
  const statusFor = {
    ssc: ['ssc_catalog', 'ssc_iss'], hapi: ['hapi_voyager1', 'hapi_newhorizons'], horizons: ['horizons_soho', 'horizons_maven'], celestrak: ['celestrak_stations'],
    dsn: ['dsn'], swpc: ['swpc'], ll2: ['launch_library'], sepc: ['sepc_daily'],
  };
  $('#source-list').innerHTML = state.sources.map((source) => {
    const keys = statusFor[source.id];
    const statuses = keys?.map((key) => state.manifest.statuses?.[key]).filter(Boolean) ?? [];
    const ok = statuses.length ? statuses.every((status) => status.ok) : null;
    const partial = statuses.some((status) => status.ok) && statuses.some((status) => !status.ok);
    const retained = statuses.length > 0 && statuses.every((status) => status.retained);
    const latest = statuses.map((status) => status.fetched_at).sort().at(-1);
    const warning = statuses.map((status) => status.warning).find(Boolean);
    const statusText = ok == null ? '参考资料' : partial ? '部分异常' : retained ? '备用快照' : ok ? '已接入' : '上游异常';
    const statusColor = ok === false ? '#ff7e8d' : retained ? '#f5c76b' : ok === true ? '#74e6b1' : '#78909e';
    return `<a class="source-card" href="${source.url}" target="_blank" rel="noopener noreferrer"><div class="source-card-top"><strong>${escapeHTML(source.short_name)}</strong><small style="color:${statusColor}">${statusText}</small></div><p>${escapeHTML(source.note)}${warning ? `<br><small>${escapeHTML(warning)}</small>` : ''}</p><div class="source-card-foot"><span>${escapeHTML(source.kind)} · ${escapeHTML(source.access)}</span><span>${latest ? `${formatBeijing(latest)} 北京` : '未计入快照'}</span></div></a>`;
  }).join('');
}

function renderHealth() {
  const statusLabels = {
    ssc_catalog: 'SSC 目录', ssc_iss: 'SSC 空间站', hapi_voyager1: '旅行者 1 号', hapi_voyager2: '旅行者 2 号',
    hapi_newhorizons: '新视野号', hapi_psp: '帕克', hapi_juno: '朱诺号', hapi_solarorbiter: '太阳轨道飞行器',
    hapi_juice: 'JUICE', hapi_bepicolombo: 'BepiColombo', hapi_psyche: '灵神星', horizons_maven: 'MAVEN',
    horizons_soho: 'SOHO', celestrak_stations: 'CelesTrak', ssc_earth: 'SSC 近地', dsn: 'DSN', swpc: '太阳风',
    launch_library: '发射计划', sepc_daily: '每日环境',
  };
  const optional = new Set(['sepc_daily']);
  const entries = Object.entries(state.manifest.statuses ?? {}).filter(([, status]) => status);
  const failed = entries.filter(([, status]) => !status.ok);
  const criticalFailed = failed.filter(([key]) => !optional.has(key));
  const generated = Date.parse(state.missionData.generated_at);
  const ageHours = Number.isFinite(generated) ? (Date.now() - generated) / 3600000 : null;
  const stale = ageHours != null && ageHours > 6;
  const failedNames = failed.map(([key]) => statusLabels[key] ?? key).join('、');
  const updateText = ageHours != null ? `最后一次更新 · ${formatBeijing(state.missionData.generated_at)} 北京` : '最后一次更新 · 未知';
  let text = '快照就绪';
  let tone = 'ok';
  if (criticalFailed.length) {
    text = `核心数据异常 · ${criticalFailed.map(([key]) => statusLabels[key] ?? key).join('、')}`;
    tone = 'error';
  } else if (failed.length) {
    text = `核心源正常 · ${failed.length} 个可选源异常`;
    tone = 'warn';
  } else if (stale) {
    text = updateText;
    tone = 'warn';
  } else if (ageHours != null) {
    text = updateText;
  }
  const status = $('#sync-status');
  status.classList.remove('ok', 'warn', 'error');
  status.classList.add(tone);
  status.lastChild.textContent = text;
  const banner = $('#health-banner');
  const showBanner = tone !== 'ok';
  banner.hidden = !showBanner;
  banner.classList.toggle('error', tone === 'error');
  if (showBanner) {
    const details = [failed.length ? `异常：${failedNames}` : '', stale ? updateText : ''].filter(Boolean).join(' · ');
    $('#health-banner-text').textContent = details || text;
  }
}

function openSources() {
  renderSources();
  $('#source-drawer').inert = false;
  $('#source-drawer').classList.add('open');
  $('#source-drawer').setAttribute('aria-hidden', 'false');
  $('#drawer-backdrop').hidden = false;
  $('#close-sources').focus();
}

function closeSources() {
  $('#source-drawer').classList.remove('open');
  $('#source-drawer').setAttribute('aria-hidden', 'true');
  $('#source-drawer').inert = true;
  $('#drawer-backdrop').hidden = true;
  $('#source-button').focus();
}

function bindEvents() {
  $$('.view-tab').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
  $$('.rail-filter').forEach((button) => button.addEventListener('click', () => {
    state.filter = button.dataset.filter;
    $$('.rail-filter').forEach((item) => item.classList.toggle('active', item === button));
    renderMissionList();
  }));
  $('#mission-search').addEventListener('input', (event) => { state.query = event.target.value; renderMissionList(); });
  $('#time-slider').addEventListener('input', (event) => updateTimeline(event.target.value));
  $('#time-back').addEventListener('click', () => updateTimeline(state.timeOffset - 1));
  $('#time-forward').addEventListener('click', () => updateTimeline(state.timeOffset + 1));
  $('#time-now').addEventListener('click', resetTime);
  $('#focus-button').addEventListener('click', () => {
    if (!scene?.focusSelected()) toast('请先在目录中选择一个目标。');
  });
  $('#reset-camera').addEventListener('click', () => scene?.resetCamera());
  $('#scale-button').addEventListener('click', () => {
    state.scale = state.scale === 'log' ? 'linear' : 'log';
    $('#scale-button').textContent = state.scale === 'log' ? 'LOG' : 'LINEAR';
    $('#scale-legend').innerHTML = `<span class="legend-line"></span>${state.scale === 'log' ? '对数压缩' : '线性距离'} · 1 AU = 149,597,870.7 km`;
    scene?.setScale(state.scale);
    $('#view-description').textContent = state.scale === 'log' ? viewMeta.solar.description : '深空任务日心位置 · 线性距离，内太阳系目标会靠近中心';
  });
  $('#close-detail').addEventListener('click', () => {
    state.selectedId = null;
    state.selectedMission = null;
    scene?.setSelected(null);
    closeDetail();
    renderMissionList();
    renderDetail();
    history.replaceState(null, '', location.pathname + location.search);
  });
  $('#detail-toggle').addEventListener('click', () => {
    const panel = $('#detail-panel');
    const open = !panel.classList.contains('has-selection') && !panel.classList.contains('open');
    if (panel.classList.contains('has-selection')) closeDetail();
    else setDetailOpen(open);
  });
  $('#source-button').addEventListener('click', openSources);
  $('#about-button').addEventListener('click', openSources);
  $('#health-details').addEventListener('click', openSources);
  $('#close-sources').addEventListener('click', closeSources);
  $('#drawer-backdrop').addEventListener('click', closeSources);
  $('#retry-scene').addEventListener('click', () => location.reload());
  $('#catalog-button').addEventListener('click', () => $('.workspace').classList.toggle('mobile-rail-open'));
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      $('.workspace').classList.add('mobile-rail-open');
      $('#mission-search').focus();
    }
    if (event.key === 'Escape') {
      if ($('#source-drawer').classList.contains('open')) closeSources();
      else if ($('#detail-panel').classList.contains('open') || $('#detail-panel').classList.contains('has-selection')) closeDetail();
      else $('.workspace').classList.remove('mobile-rail-open');
    }
    if (event.key === 'Tab' && $('#source-drawer').classList.contains('open')) {
      const focusable = [...$('#source-drawer').querySelectorAll('a[href], button:not([disabled]), input:not([disabled])')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  });
}

function updateClocks() {
  $('#utc-clock').textContent = formatClock(new Date());
  updateCountdowns($('#data-view'));
}

async function init() {
  bindEvents();
  updateClocks();
  setInterval(updateClocks, 1000);
  try {
    scene = new SpaceScene($('#space-canvas'), $('#scene-container'), $('#map-labels'), (id) => selectTarget(id));
  } catch (error) {
    console.error(error);
    $('#scene-error-text').textContent = `${error.message}。数据视图仍可使用，三维轨道需要支持 WebGL 的浏览器。`;
    $('#scene-error').hidden = false;
  }

  const names = ['manifest.json', 'sources.json', 'catalog.json', 'missions.json', 'earth.json', 'dsn.json', 'weather.json', 'space-environment.json', 'launches.json'];
  const results = await Promise.allSettled(names.map(loadJSON));
  const values = Object.fromEntries(names.map((name, index) => [name.replace('.json', ''), results[index].status === 'fulfilled' ? results[index].value : null]));
  state.manifest = values.manifest ?? { statuses: {} };
  state.sources = values.sources?.sources ?? [];
  state.catalog = values.catalog ?? { catalog: [] };
  state.missionData = values.missions ?? state.missionData;
  state.earth = values.earth ?? state.earth;
  state.dsn = values.dsn ?? state.dsn;
  state.weather = values.weather ?? state.weather;
  state.spaceEnvironment = values['space-environment'] ?? state.spaceEnvironment;
  state.launches = values.launches ?? state.launches;

  scene?.setSolarData(state.missionData);
  scene?.setEarthData(state.earth.objects, state.missionData.missions);
  $('#snapshot-time').textContent = formatBeijing(state.missionData.generated_at);
  renderHealth();
  renderMissionList();
  switchView('solar');
  $('#loading-state').classList.add('done');
  $('#loading-state').setAttribute('aria-hidden', 'true');
  $('#loading-state').inert = true;
  setTimeout(() => { $('#loading-state').hidden = true; }, 450);

  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash && findTarget(hash)) await selectTarget(hash, { initial: true });
  else if (findTarget('voyager1')) await selectTarget('voyager1', { initial: true });

  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length) toast(`${failed.length} 个数据文件读取失败，已保留可用的视图。`);
}

init().catch((error) => {
  console.error(error);
  const loading = $('#loading-state');
  loading.hidden = false;
  loading.inert = false;
  loading.removeAttribute('aria-hidden');
  loading.classList.remove('done');
  loading.innerHTML = `<strong>数据舱初始化失败</strong><small>${escapeHTML(error.message)}</small><button id="retry-init" type="button">重新加载</button>`;
  $('#retry-init').addEventListener('click', () => location.reload());
});
