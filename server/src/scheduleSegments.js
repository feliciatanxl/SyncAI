const MINUTE = 60_000

// Each window contributes zero minutes or any length from the minimum to its
// capacity. Compute the achievable totals from each suffix in linear time.
function dayOptions({ windows, capacity }, minimum, effort) {
  const limit = Math.min(capacity, effort)
  const lengths = windows.map(({ start, end }) => Math.floor((end - start) / MINUTE))
  const options = Array.from({ length: windows.length + 1 }, () => new Uint8Array(limit + 1))
  options.at(-1)[0] = 1
  for (let i = windows.length - 1; i >= 0; i--) {
    const allowed = lengths[i]
    const next = options[i + 1]
    let reachable = 0
    for (let minutes = 0; minutes <= limit; minutes++) {
      if (minutes >= minimum) reachable += next[minutes - minimum]
      if (minutes > allowed) reachable -= next[minutes - allowed - 1]
      options[i][minutes] = Number(Boolean(next[minutes] || reachable))
    }
  }
  return { windows, lengths, options }
}

export function allocateSegments(days, effort, minimum) {
  if (effort < minimum * 2 || days.reduce((sum, day) => sum + day.capacity, 0) < effort) return []
  const daily = days.filter(({ capacity, windows }) => capacity >= minimum && windows.length)
    .map((day) => dayOptions(day, minimum, effort))
  const totals = Array.from({ length: daily.length + 1 }, () => new Uint8Array(effort + 1))
  totals.at(-1)[0] = 1
  for (let i = daily.length - 1; i >= 0; i--) {
    const options = daily[i].options[0]
    const next = totals[i + 1]
    for (let used = 0; used < options.length; used++) {
      if (!options[used]) continue
      for (let rest = 0; used + rest <= effort; rest++) {
        if (next[rest]) totals[i][used + rest] = 1
      }
    }
  }
  if (!totals[0][effort]) return []

  // Prefer earlier days and windows while leaving a feasible remainder.
  let remaining = effort
  const segments = []
  for (const [index, { windows, lengths, options }] of daily.entries()) {
    let dailyEffort = Math.min(remaining, options[0].length - 1)
    while (!options[0][dailyEffort] || !totals[index + 1][remaining - dailyEffort]) dailyEffort--
    remaining -= dailyEffort
    for (let i = 0; i < windows.length && dailyEffort > 0; i++) {
      const possible = options[i + 1]
      let minutes = Math.min(lengths[i], dailyEffort)
      while (minutes >= minimum && !possible[dailyEffort - minutes]) minutes--
      if (minutes < minimum) continue
      const { start, end, focus } = windows[i]
      const length = minutes * MINUTE
      const preferred = focus?.map((period) => Math.ceil(Math.max(start, period.start) / MINUTE) * MINUTE)
        .find((candidate, j) => candidate + length <= Math.min(end, focus[j].end))
      const begin = preferred ?? start
      segments.push({ start: begin, end: begin + length, durationMinutes: minutes })
      dailyEffort -= minutes
    }
  }
  return segments
}
