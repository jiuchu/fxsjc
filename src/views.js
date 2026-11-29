import { escapeHTML, formatAu, formatBeijing, formatDistanceKm, formatLightTime, formatUTC, provenanceLabel } from './data.js';

function latestSample(data) {
  return data.samples?.at(-1) ?? null;
}

function weatherPolyline(samples, key, width, height, minimum, maximum, color, area = false) {
  const left = 48;
  const right = 18;
  const top = 16;
  const bottom = 28;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const range = maximum - minimum || 1;
  const points = samples.map((sample, index) => {
    const x = left + index / Math.max(1, samples.length - 1) * plotWidth;
    const y = top + (1 - (sample[key] - minimum) / range) * plotHeight;
    return [x, y];
  });
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const areaPath = area ? `${line} L${points.at(-1)?.[0] ?? left},${height - bottom} L${left},${height - bottom} Z` : '';
  return { line, areaPath, points, color };
}

function weatherChart(samples) {
  const width = 860;
  const height = 250;
  const speeds = samples.map((sample) => sample.speed_km_s);
  const densities = samples.map((sample) => sample.density_cm3);
  const temperatures = samples.map((sample) => sample.temperature_k);
  const speed = weatherPolyline(samples, 'speed_km_s', width, height, Math.min(...speeds) * 0.96, Math.max(...speeds) * 1.02, '#77e4f4', true);
  const density = weatherPolyline(samples, 'density_cm3', width, height, Math.min(...densities) * 0.9, Math.max(...densities) * 1.05, '#ffc46b');
  const temperature = weatherPolyline(samples, 'temperature_k', width, height, Math.min(...temperatures) * 0.9, Math.max(...temperatures) * 1.05, '#b5a2ff');
  const speedTop = Math.max(...speeds) * 1.02;
  const speedBottom = Math.min(...speeds) * 0.96;
  const grid = Array.from({ length: 5 }, (_, index) => {
    const y = 16 + index / 4 * (height - 44);
    const label = speedTop - index / 4 * (speedTop - speedBottom);
    return `<line class="chart-grid" x1="48" y1="${y}" x2="${width - 18}" y2="${y}"></line><text class="chart-axis" x="38" y="${y + 3}" text-anchor="end">${Math.round(label)}</text>`;
  }).join('');
  const dots = speed.points.filter((_, index) => index % 18 === 0 || index === speed.points.length - 1).map(([x, y], index) => {
    const sampleIndex = index === Math.floor((speed.points.length - 1) / 18) ? samples.length - 1 : index * 18;
    const sample = samples[sampleIndex] ?? samples.at(-1);
    return `<circle class="chart-dot" cx="${x}" cy="${y}" r="3"><title>${escapeHTML(formatBeijing(sample.sample_time, true))} · ${sample.speed_km_s.toFixed(1)} km/s</title></circle>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="最近三小时太阳风速度、密度和温度">
    <defs><linearGradient id="weatherGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#77e4f4" stop-opacity=".22"></stop><stop offset="100%" stop-color="#77e4f4" stop-opacity="0"></stop></linearGradient></defs>
    ${grid}
    <path class="chart-area" d="${speed.areaPath}"></path>
    <path class="chart-line" data-series="temperature" d="${temperature.line}" style="stroke:#b5a2ff;opacity:.72"></path>
    <path class="chart-line" data-series="density" d="${density.line}" style="stroke:#ffc46b;opacity:.72"></path>
    <path class="chart-line" data-series="speed" d="${speed.line}"></path>
    ${dots}
    <text class="chart-axis" x="48" y="${height - 7}">${escapeHTML(formatBeijing(samples[0]?.sample_time).slice(5))}</text>
    <text class="chart-axis" x="${width - 18}" y="${height - 7}" text-anchor="end">${escapeHTML(formatBeijing(samples.at(-1)?.sample_time).slice(5))}</text>
  </svg>`;
}

function renderDailyIndices(data) {
  const records = data.records?.slice(-7) ?? [];
  if (!records.length) return '<div class="panel-card view-empty">每日环境数据暂不可用。</div>';
  const value = (input) => Number.isFinite(input) ? String(input) : '—';
  const rows = records.slice().reverse().map((record) => `<tr><td>${escapeHTML(record.sample_date)}</td><td>${value(record.f107)}</td><td>${value(record.ssn)}</td><td>${value(record.m_flares)}</td><td>${value(record.x_flares)}</td><td>${value(record.ap)}</td></tr>`).join('');
  return `<div class="panel-card indices-panel"><div class="panel-card-heading"><span>每日环境数据</span><small>国家空间科学中心空间环境预报中心</small></div><div class="indices-scroll"><table class="indices-table"><thead><tr><th>日期</th><th>F10.7</th><th>太阳黑子数</th><th>M 级耀斑</th><th>X 级耀斑</th><th>Ap 指数</th></tr></thead><tbody>${rows}</tbody></table></div><div class="indices-note">日值按来源日期排列；空单元格表示来源尚未发布，不是 0。</div></div>`;
}

export function renderWeather(data, dailyIndices = { records: [] }) {
  const sample = latestSample(data);
  if (!sample) return '<div class="view-empty">太阳风快照不可用。请查看数据来源面板中的上游状态。</div>';
  return `<div class="data-view-header"><div><h2>太阳风与日地环境</h2><p>NOAA SWPC 分钟级太阳风 · 空间环境预报中心每日环境数据</p></div><div class="data-stamp">最近采样<strong>${escapeHTML(formatBeijing(sample.sample_time, true))} 北京</strong>快照 ${escapeHTML(formatBeijing(data.generated_at))} 北京</div></div>
    <div class="kpi-grid">
      <div class="kpi cyan"><span class="kpi-label">太阳风速度</span><strong>${sample.speed_km_s.toFixed(1)}</strong><small>km/s</small></div>
      <div class="kpi amber"><span class="kpi-label">质子密度</span><strong>${sample.density_cm3.toFixed(2)}</strong><small>粒子 / cm³</small></div>
      <div class="kpi"><span class="kpi-label">质子温度</span><strong>${(sample.temperature_k / 1000).toFixed(1)}k</strong><small>K</small></div>
      <div class="kpi"><span class="kpi-label">主源</span><strong style="font-size:18px">${escapeHTML(sample.source || '—')}</strong><small>RTSW Wind</small></div>
    </div>
    <div class="panel-card"><div class="panel-card-heading"><span>最近三小时变化</span><small>点击图例可显示或隐藏</small></div><div class="chart-wrap">${weatherChart(data.samples)}</div><div class="chart-legend"><span data-legend="speed"><i></i>速度 · km/s</span><span class="density" data-legend="density"><i></i>密度 · cm⁻³</span><span class="temperature" data-legend="temperature"><i></i>温度 · K</span></div></div>
    ${renderDailyIndices(dailyIndices)}`;
}

export function bindWeatherChart(root) {
  root.querySelectorAll('[data-legend]').forEach((button) => {
    button.style.cursor = 'pointer';
    button.addEventListener('click', () => {
      const path = root.querySelector(`[data-series="${button.dataset.legend}"]`);
      if (!path) return;
      path.style.display = path.style.display === 'none' ? '' : 'none';
      button.style.opacity = path.style.display === 'none' ? '.35' : '1';
    });
  });
}

function formatDishDistance(distance) {
  return formatDistanceKm(distance).replace('十亿', 'B').replace('百万', 'M').replace('千', 'k');
}

export function renderDSN(data) {
  const connected = data.dishes.filter((dish) => dish.targets.length);
  const activeSignals = data.dishes.flatMap((dish) => dish.signals).filter((signal) => signal.active);
  const targets = new Set(connected.flatMap((dish) => dish.targets.map((target) => target.code))).size;
  const cards = connected.map((dish) => {
    const target = dish.targets[0];
    const signals = dish.signals.filter((signal) => signal.target === target.code);
    return `<article class="dsn-dish"><div class="dsn-id">DSS-${escapeHTML(dish.id)} · ${escapeHTML(dish.location)}</div><h3 class="dsn-target">${escapeHTML(target.name)}</h3><div class="dsn-location">${escapeHTML(target.code)} · ${escapeHTML(dish.activity)}</div><div class="dsn-metrics"><div><span>距离</span><strong>${formatDishDistance(target.distance_km)} km</strong></div><div><span>往返光行时</span><strong>${formatLightTime(target.round_trip_seconds)}</strong></div></div><div class="signal-list">${signals.map((signal) => `<div class="signal ${signal.active ? 'active' : ''}"><i></i>${escapeHTML(signal.band)} 波段 · ${signal.direction === 'up' ? '上行' : signal.direction === 'down' ? '下行' : escapeHTML(signal.direction)}${signal.rate ? ` · ${(signal.rate / 1e6).toFixed(signal.rate >= 1e6 ? 1 : 0)} ${signal.rate >= 1e6 ? 'Mb/s' : 'b/s'}` : ''}</div>`).join('')}</div></article>`;
  }).join('');
  const orbit = `<svg viewBox="0 0 300 220" aria-label="深空网络三个站点分布示意"><ellipse class="orbit-path" cx="150" cy="110" rx="118" ry="48"></ellipse><ellipse class="orbit-path" cx="150" cy="110" rx="118" ry="48" transform="rotate(60 150 110)"></ellipse><ellipse class="orbit-active" cx="150" cy="110" rx="118" ry="48" transform="rotate(-60 150 110)"></ellipse><circle class="dish-point" cx="150" cy="110" r="5"></circle><circle class="dish-point" cx="66" cy="138" r="4"></circle><circle class="dish-point" cx="150" cy="35" r="4"></circle><circle class="dish-point" cx="233" cy="139" r="4"></circle><text x="52" y="163">MADRID</text><text x="127" y="22">GOLDSTONE</text><text x="211" y="164">CANBERRA</text></svg>`;
  return `<div class="data-view-header"><div><h2>深空网络</h2><p>天线、当前目标与链路状态 · 不是航天器轨道或科学遥测</p></div><div class="data-stamp">DSN 采样<strong>${escapeHTML(formatBeijing(data.sample_time, true))} 北京</strong>快照 ${escapeHTML(formatBeijing(data.generated_at))} 北京</div></div>
    <div class="kpi-grid"><div class="kpi cyan"><span class="kpi-label">有目标的站点</span><strong>${connected.length}</strong><small> / ${data.count} 个天线</small></div><div class="kpi"><span class="kpi-label">目标代号</span><strong>${targets}</strong><small>去重后的通信目标</small></div><div class="kpi"><span class="kpi-label">活跃信号</span><strong>${activeSignals.length}</strong><small>上行或下行链路</small></div><div class="kpi amber"><span class="kpi-label">最远目标</span><strong>${formatDishDistance(Math.max(...connected.flatMap((dish) => dish.targets.map((target) => target.distance_km))))}</strong><small>km</small></div></div>
    <div class="dsn-layout"><div class="dsn-grid">${cards || '<div class="view-empty">当前没有可见目标。</div>'}</div><div class="dsn-summary"><div class="summary-orbit">${orbit}</div><div class="summary-list"><div class="summary-row"><span>Goldstone</span><strong>${connected.filter((dish) => dish.location === 'Goldstone').length}</strong></div><div class="summary-row"><span>Madrid</span><strong>${connected.filter((dish) => dish.location === 'Madrid').length}</strong></div><div class="summary-row"><span>Canberra</span><strong>${connected.filter((dish) => dish.location === 'Canberra').length}</strong></div><div class="summary-row"><span>距离来源</span><strong>DSN Now</strong></div></div></div></div>`;
}

function countdown(net) {
  const difference = Date.parse(net) - Date.now();
  if (!Number.isFinite(difference)) return '—';
  if (difference <= 0) return '已到 NET';
  const hours = difference / 3600000;
  if (hours < 1) return `${Math.max(1, Math.round(difference / 60000))} 分钟`;
  if (hours < 48) return `${hours.toFixed(1)} 小时`;
  return `${(hours / 24).toFixed(1)} 天`;
}

export function renderLaunches(data) {
  if (!data.launches.length) return '<div class="view-empty">当前快照没有 NET 在未来且状态有效的发射记录。</div>';
  const cards = data.launches.map((launch) => `<article class="launch-card"><div class="launch-time"><strong>${escapeHTML(formatBeijing(launch.net).slice(5, 16))}</strong><small>${escapeHTML(formatBeijing(launch.net).slice(0, 4))} · 北京</small></div><div class="launch-name"><strong>${escapeHTML(launch.name)}</strong><small>${escapeHTML(launch.mission || launch.rocket || '任务信息待更新')}</small><span class="launch-status"><i></i>${escapeHTML(launch.status)}</span></div><div class="launch-provider"><strong>${escapeHTML(launch.provider_abbrev || launch.provider)}</strong><small>${escapeHTML(launch.rocket)}</small></div><div class="launch-site"><strong>${escapeHTML(launch.pad)}</strong><small data-countdown="${escapeHTML(launch.net)}">${countdown(launch.net)}</small></div></article>`).join('');
  return `<div class="data-view-header"><div><h2>发射计划</h2><p>仅显示 NET 不早于快照时间且未成功、失败或部分失败的记录</p></div><div class="data-stamp">未来记录<strong>${data.count} 次</strong>快照 ${escapeHTML(formatBeijing(data.generated_at))} 北京</div></div><div class="launch-list">${cards}</div>`;
}

export function updateCountdowns(root) {
  root.querySelectorAll('[data-countdown]').forEach((element) => { element.textContent = countdown(element.dataset.countdown); });
}

export function renderMissionDetail(mission, point, options = {}) {
  if (!mission) return '<div class="detail-empty"><div class="detail-empty-orbit"></div><h2>选择一个目标</h2><p>从目录选择航天器，或直接点击轨道上的标记查看星历、时间和数据口径。</p></div>';
  const isEarthGP = mission.category === 'earth-gp';
  const object = mission.object;
  const radiusAu = point?.radius_au;
  const radiusKm = point?.radius_km ?? (point?.position_km ? Math.hypot(...point.position_km) : Number.isFinite(radiusAu) ? radiusAu * 149597870.7 : null);
  const badge = point ? provenanceLabel(point.provenance) : isEarthGP ? 'TLE 轨道推算' : '暂无位置';
  const source = isEarthGP ? 'CelesTrak' : mission.source;
  const dataset = isEarthGP ? `NORAD ${object.NORAD_CAT_ID}` : mission.dataset;
  const positionTime = formatBeijing(point?.sample_time).split(' ');
  const positionZone = positionTime[1] ? `${positionTime[1]} · 北京` : '北京';
  const rows = [
    ['数据源', source],
    ['数据集 / 编号', dataset],
    ['采样时刻 · 北京', formatBeijing(point?.sample_time, true)],
    ['采样时刻 · UTC', formatUTC(point?.sample_time, true)],
    ['坐标系', point?.coordinate_frame ?? '—'],
    ['单位', point?.units ?? (isEarthGP ? 'km, km/s' : '—')],
  ];
  if (object?.EPOCH) rows.push(['轨道根数时刻 · 北京', formatBeijing(object.EPOCH, true)]);
  if (Number.isFinite(object?.INCLINATION)) rows.push(['轨道倾角', `${object.INCLINATION.toFixed(4)}°`]);
  if (Number.isFinite(object?.ECCENTRICITY)) rows.push(['偏心率', object.ECCENTRICITY.toFixed(8)]);
  if (point?.latitude_hgi != null) rows.push(['HGI 纬度', `${point.latitude_hgi.toFixed(4)}°`]);
  if (point?.longitude_hgi != null) rows.push(['HGI 经度', `${point.longitude_hgi.toFixed(4)}°`]);
  if (options.dsn) {
    rows.push(['通信距离', formatDistanceKm(options.dsn.distance_km)]);
    rows.push(['往返光行时', formatLightTime(options.dsn.round_trip_seconds)]);
    rows.push(['地面站', `DSS-${options.dsn.dish.id} · ${options.dsn.dish.location}`]);
  }
  const warning = mission.warning ? `<div class="detail-section"><h3>数据状态</h3><p style="margin:0;color:#ffc46b;font-size:10px;line-height:1.8">${escapeHTML(mission.warning)}</p></div>` : '';
  return `<div class="detail-hero"><div class="detail-code">${escapeHTML(mission.code)}</div><h2>${escapeHTML(mission.name)}</h2><p>${escapeHTML(mission.agency)}<br>${escapeHTML(mission.description ?? '')}</p><span class="detail-badge ${point?.provenance === 'definitive' ? 'definitive' : ''}"><i></i>${escapeHTML(badge)}</span></div>
    <div class="metric-grid"><div class="metric"><span>${radiusAu != null ? '日心距离' : '轨道半径'}</span><strong>${radiusAu != null ? formatAu(radiusAu) : Number.isFinite(radiusKm) ? formatDistanceKm(radiusKm) : '—'}</strong><small>${radiusAu != null ? 'HGI' : point?.coordinate_frame ?? '—'}</small></div><div class="metric"><span>${options.dsn ? '往返光行时' : '位置时刻'}</span><strong>${options.dsn ? formatLightTime(options.dsn.round_trip_seconds) : positionTime[0]}</strong><small>${options.dsn ? '通信链路' : positionZone}</small></div></div>
    ${warning}<div class="detail-section"><h3>位置与来源</h3><dl class="data-rows">${rows.map(([label, value]) => `<div class="data-row"><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl><a class="source-link" href="${source === 'HAPI' ? 'https://cdaweb.gsfc.nasa.gov/hapi/' : source === 'CelesTrak' ? 'https://celestrak.org/' : 'https://sscweb.gsfc.nasa.gov/'}" target="_blank" rel="noopener noreferrer">查看官方来源<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"></path><path d="M18 13v7H4V6h7"></path></svg></a></div>`;
}

export function renderViewOverview(view, state) {
  if (view === 'weather') {
    const sample = latestSample(state.weather);
    return `<div class="detail-hero"><div class="detail-code">NOAA SWPC</div><h2>空间天气</h2><p>太阳风是环境数据，不属于某一艘飞行器的工程遥测。</p></div><div class="detail-section"><h3>当前快照</h3><dl class="data-rows"><div class="data-row"><dt>速度</dt><dd>${sample ? `${sample.speed_km_s.toFixed(1)} km/s` : '—'}</dd></div><div class="data-row"><dt>密度</dt><dd>${sample ? `${sample.density_cm3.toFixed(2)} cm⁻³` : '—'}</dd></div><div class="data-row"><dt>温度</dt><dd>${sample ? `${sample.temperature_k.toFixed(0)} K` : '—'}</dd></div><div class="data-row"><dt>采样 · 北京</dt><dd>${formatBeijing(sample?.sample_time, true)}</dd></div></dl></div>`;
  }
  if (view === 'dsn') {
    const connected = state.dsn.dishes.filter((dish) => dish.targets.length);
    return `<div class="detail-hero"><div class="detail-code">NASA DSN NOW</div><h2>通信链路</h2><p>距离与往返光行时来自天线当前目标，不用于反推精密轨道。</p></div><div class="detail-section"><h3>当前目标</h3><dl class="data-rows">${connected.slice(0, 8).map((dish) => `<div class="data-row"><dt>DSS-${escapeHTML(dish.id)}</dt><dd>${escapeHTML(dish.targets.map((target) => target.code).join(' / '))}</dd></div>`).join('')}</dl></div>`;
  }
  if (view === 'launches') {
    return `<div class="detail-hero"><div class="detail-code">LAUNCH LIBRARY 2</div><h2>发射计划</h2><p>NET 是预计发射时间，可能随任务状态变化。</p></div><div class="detail-section"><h3>筛选口径</h3><dl class="data-rows"><div class="data-row"><dt>时间</dt><dd>NET ≥ 快照时间</dd></div><div class="data-row"><dt>状态</dt><dd>排除成功、失败、部分失败</dd></div><div class="data-row"><dt>记录</dt><dd>${state.launches.count} 次</dd></div></dl></div>`;
  }
  return '<div class="detail-empty"><div class="detail-empty-orbit"></div><h2>选择一个目标</h2><p>从目录选择航天器，或直接点击轨道上的标记查看星历、时间和数据口径。</p></div>';
}
