import type { OsuBeatmapset } from "./osuApi"

const TITLE_NOISE = /\b(feat(?:uring)?|ft|with)\b.*$/i
const VERSION_NOISE = /\b(remaster(?:ed)?|live|radio edit|single version|album version|original mix|official audio|explicit)\b/gi
const STOP_WORDS = new Set(["a", "an", "and", "of", "the"])

export function normalizeText(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^a-z0-9]+/g, " ")
		.trim()
		.replace(/\s+/g, " ")
}

export function normalizeTitle(value: string): string {
	const withoutFeatures = value.replace(TITLE_NOISE, " ")
	const withoutVersions = withoutFeatures.replace(VERSION_NOISE, " ")
	return normalizeText(withoutVersions)
}

function tokens(value: string): string[] {
	return value.split(" ").filter(token => token.length > 0 && !STOP_WORDS.has(token))
}

function tokenScore(left: string, right: string): number {
	const a = new Set(tokens(left))
	const b = new Set(tokens(right))
	if (a.size === 0 || b.size === 0) return 0
	let common = 0
	a.forEach(token => { if (b.has(token)) common++ })
	return (2 * common) / (a.size + b.size)
}

function bigramScore(left: string, right: string): number {
	if (left === right) return 1
	if (left.length < 2 || right.length < 2) return 0
	const counts = new Map<string, number>()
	for (let i = 0; i < left.length - 1; i++) {
		const pair = left.slice(i, i + 2)
		counts.set(pair, (counts.get(pair) || 0) + 1)
	}
	let common = 0
	for (let i = 0; i < right.length - 1; i++) {
		const pair = right.slice(i, i + 2)
		const count = counts.get(pair) || 0
		if (count > 0) {
			common++
			counts.set(pair, count - 1)
		}
	}
	return (2 * common) / (left.length + right.length - 2)
}

function similarity(left: string, right: string): number {
	if (!left || !right) return 0
	if (left === right) return 1
	return Math.max(tokenScore(left, right), bigramScore(left, right))
}

export function beatmapMatchScore(trackArtist: string, trackTitle: string, map: OsuBeatmapset): number {
	const wantedTitle = normalizeTitle(trackTitle)
	const mapTitles = [map.title, map.title_unicode || ""].map(normalizeTitle).filter(Boolean)
	const wantedArtist = normalizeText(trackArtist.replace(TITLE_NOISE, " "))
	const mapArtists = [map.artist, map.artist_unicode || ""].map(normalizeText).filter(Boolean)
	const titleSimilarity = Math.max(...mapTitles.map(value => similarity(wantedTitle, value)))
	const artistSimilarity = Math.max(...mapArtists.map(value => similarity(wantedArtist, value)))
	const wantedTokens = tokens(wantedTitle)

	// A one-word title must be exact; otherwise generic titles create many false positives.
	if (wantedTokens.length === 1 && !mapTitles.includes(wantedTitle)) return 0

	// Never accept a result just because the artist matches.
	const accepted = (titleSimilarity >= 0.78 && artistSimilarity >= 0.35)
		|| (titleSimilarity >= 0.94 && artistSimilarity >= 0.15)
	if (!accepted) return 0

	return titleSimilarity * 0.78 + artistSimilarity * 0.22
}

function durationAdjustment(trackDurationSeconds: number | undefined, map: OsuBeatmapset): number {
	if (!trackDurationSeconds || !map.beatmaps?.length) return 0
	const durations = map.beatmaps.map(beatmap => beatmap.total_length).filter(Boolean).sort((a, b) => a - b)
	if (durations.length === 0) return 0
	const mapDuration = durations[Math.floor(durations.length / 2)]
	const difference = Math.abs(trackDurationSeconds - mapDuration)
	const ratio = difference / Math.max(trackDurationSeconds, mapDuration)
	if (difference <= 12 || ratio <= 0.08) return 0.06
	if (ratio <= 0.18) return 0.02
	if (ratio >= 0.45) return -0.12
	return 0
}

export function rankMatchingBeatmaps(
	trackArtist: string,
	trackTitle: string,
	maps: OsuBeatmapset[],
	trackDurationSeconds?: number,
): OsuBeatmapset[] {
	return maps
		.map(map => {
			const baseScore = beatmapMatchScore(trackArtist, trackTitle, map)
			const score = baseScore > 0 ? baseScore + durationAdjustment(trackDurationSeconds, map) : 0
			return { map, score }
		})
		.filter(result => result.score > 0)
		.sort((a, b) => b.score - a.score)
		.map(result => Object.assign({}, result.map, {
			_matchConfidence: result.score >= 0.9 ? "exact" as const : "probable" as const,
		}))
}
