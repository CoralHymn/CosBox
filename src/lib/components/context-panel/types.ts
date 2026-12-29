/**
 * Props-driven view models for the OpenChamber-style context and work-status UI.
 *
 * The panels only render these values. Context breakdown and generation metrics
 * are produced elsewhere; integration passes a view model in and does not need
 * to import any store or pipeline module here.
 */

export type ContextPanelStatus = 'loading' | 'ready' | 'empty' | 'error';

export type ContextInputKind = 'user' | 'assistant' | 'tool' | 'other';

/** Token buckets for the input composition bar. Keys match the breakdown owner. */
export interface ContextInputBreakdown {
	user: number;
	assistant: number;
	tool: number;
	other: number;
	/** Optional upstream total; when omitted the panel uses usedTokens or the bucket sum. */
	total?: number;
}

export interface ContextCompactionView {
	/** A compaction summary exists; the current fill is unknown until the next reply. */
	compacted?: boolean;
	autoCompact?: boolean;
	/** Auto-compaction threshold, 0-100. Also draws the marker on the fill bar. */
	thresholdPercent?: number;
	/** Recent messages kept after compaction. */
	keptRecent?: number;
	compacting?: boolean;
}

export interface ContextPanelView {
	status: ContextPanelStatus;
	model?: string | null;
	/** Tokens currently occupying the context window. */
	usedTokens?: number | null;
	/** Model context window size. */
	windowTokens?: number | null;
	/** Optional precomputed percentage; derived from usedTokens / windowTokens when omitted. */
	percent?: number | null;
	breakdown?: ContextInputBreakdown | null;
	cacheHitPercent?: number | null;
	costUsd?: number | null;
	compaction?: ContextCompactionView | null;
	error?: string | null;
	emptyHint?: string;
	loadingLabel?: string;
	/** Timestamp of the reading, in milliseconds. */
	updatedAt?: number | null;
}

export type WorkStatusState = 'loading' | 'ready' | 'empty' | 'error';

export type WorkStatusPhaseKey =
	'idle' | 'waiting' | 'thinking' | 'streaming' | 'tool' | 'done' | 'stopped' | 'error';

/** A known phase key, or a caller-supplied label shown as-is. */
export type WorkStatusPhase = WorkStatusPhaseKey | (string & {});

export interface MonitorPanelView {
	status: WorkStatusState;
	model?: string | null;
	phase?: WorkStatusPhase | null;
	inputTokens?: number | null;
	outputTokens?: number | null;
	/** Time to first token, in milliseconds. */
	ttftMs?: number | null;
	/** Output tokens per second. */
	tps?: number | null;
	/** Wall-clock duration, in milliseconds. */
	elapsedMs?: number | null;
	/** Provider or client stop reason, such as stop, length or aborted. */
	stopReason?: string | null;
	error?: string | null;
	emptyHint?: string;
	loadingLabel?: string;
	updatedAt?: number | null;
}
