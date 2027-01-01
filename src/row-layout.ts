// Where each row of the virtual list sits when rows may differ in height (pure).
// Rows not yet drawn are assumed to be one row tall; drawn rows report their real height,
// kept by key so a refresh that reorders or filters the list keeps what was measured.

/**
 * Whether long tasks wrap: as the view's option says, or, when nobody has chosen, on phones only.
 * Their task column is narrow, and with no mouse there is no tooltip to show the rest of a cut-off task.
 */
export const wrapsRows = (saved: unknown, phone: boolean): boolean => (typeof saved === 'boolean' ? saved : phone);

export class RowLayout {
	private estimate: number;
	private measured = new Map<string, number>();
	private keys: string[] = [];
	/** offsets[i] is the top of row i; offsets[keys.length] is the total height. */
	private offsets: number[] = [0];

	constructor(estimate: number) {
		this.estimate = estimate;
	}

	get count(): number {
		return this.keys.length;
	}

	get total(): number {
		return this.offsets[this.keys.length] ?? 0;
	}

	setKeys(keys: string[]): void {
		this.keys = keys;
		this.rebuild();
	}

	/** Forget every measured height, e.g. when the list's width changes and rows rewrap. */
	clear(): void {
		this.measured.clear();
		this.rebuild();
	}

	offsetOf(index: number): number {
		return this.offsets[Math.max(0, Math.min(index, this.keys.length))] ?? 0;
	}

	heightOf(index: number): number {
		const key = this.keys[index];
		return key === undefined ? 0 : (this.measured.get(key) ?? this.estimate);
	}

	/** The rows that overlap [top, top + viewport), widened by `overscan` rows each way: [start, end). */
	range(top: number, viewport: number, overscan: number): [number, number] {
		const n = this.keys.length;
		if (n === 0) return [0, 0];
		const first = this.indexAt(Math.max(0, top));
		let end = this.indexAt(Math.max(0, top + viewport));
		// The row holding the bottom edge is shown too, unless the edge is exactly its top.
		if (end < n && (this.offsets[end] ?? 0) < top + viewport) end++;
		return [Math.max(0, first - overscan), Math.min(n, Math.max(end, first + 1) + overscan)];
	}

	/**
	 * Record drawn rows' heights. Returns whether anything changed, and how far the rows above
	 * `anchor` moved, so the caller can scroll by that much and keep the same row in view.
	 */
	measure(heights: Array<[index: number, height: number]>, anchor: number): { changed: boolean; shiftAbove: number } {
		let changed = false;
		let shiftAbove = 0;
		for (const [index, height] of heights) {
			const key = this.keys[index];
			if (key === undefined || !(height > 0)) continue;
			const before = this.heightOf(index);
			if (height === before) continue;
			this.measured.set(key, height);
			changed = true;
			if (index < anchor) shiftAbove += height - before;
		}
		if (changed) this.rebuild();
		return { changed, shiftAbove };
	}

	/** The last row whose top is at or above `y`. */
	private indexAt(y: number): number {
		let lo = 0;
		let hi = this.keys.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if ((this.offsets[mid] ?? 0) <= y) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	}

	private rebuild(): void {
		const n = this.keys.length;
		const offsets = new Array<number>(n + 1);
		offsets[0] = 0;
		for (let i = 0; i < n; i++) offsets[i + 1] = (offsets[i] ?? 0) + this.heightOf(i);
		this.offsets = offsets;
	}
}
