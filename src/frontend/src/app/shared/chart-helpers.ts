const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#ec4899'];

export function palette(n: number): string[] {
  return Array.from({ length: n }, (_, i) => PALETTE[i % PALETTE.length]);
}

/** Neutral slate tones that stay readable in both light and dark themes. */
export function chartTextColor(): string { return '#94a3b8'; }

export function chartGridColor(): string { return 'rgba(148, 163, 184, 0.25)'; }

export function barOptions() {
  return {
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { ticks: { color: chartTextColor() }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { color: chartTextColor(), precision: 0 }, grid: { color: chartGridColor() } }
    }
  };
}

export function doughnutOptions() {
  return { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { position: 'bottom', labels: { color: chartTextColor(), usePointStyle: true } } } };
}

