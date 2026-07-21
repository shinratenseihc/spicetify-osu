/**
 * main.ts — Entry point
 *
 * Responsibilities (and only these):
 *   1. Wait for Spicetify + DOM to be ready
 *   2. Inject the player button
 *   3. Listen for track changes and fetch beatmaps
 *   4. Start the tracklist watcher (badge on playlist tracks)
 *
 * For UI logic         → popup.ts, player-button.ts
 * For rendering        → renderer.ts
 * For API calls        → osuApi.ts
 * For shared state     → store.ts
 * For playlist badges  → tracklist-watcher.ts
 */
import { searchBeatmapsets, searchBeatmapsetsByArtist } from "./osuApi"
import { setState, currentTrackId } from "./store"
import { injectPlayerButton, setPlayerButtonVisible } from "./player-button"
import { closePopup } from "./popup"
import { startTracklistWatcher } from "./tracklist-watcher"
import { rankMatchingBeatmaps } from "./matching"

// ─── Track change handler ─────────────────────────────────────────────────────

let activeSearch: AbortController | null = null
let searchGeneration = 0

async function onSongChange() {
	const meta = Spicetify.Player.data?.item?.metadata
	if (!meta) return

	const trackId = Spicetify.Player.data?.item?.uri
	const artist = meta["artist_name"] ?? ""
	const title = meta["title"] ?? ""
	const query = `${artist} ${title}`.trim()
	const durationMs = Number(meta["duration"] || meta["duration_ms"] || 0)
	const durationSeconds = durationMs > 0 ? durationMs / 1000 : undefined

	if (!query || trackId === currentTrackId) return

	setState({ currentTrackId: trackId, currentArtist: artist, currentTitle: title })
	setState({ matchedMaps: [], artistMaps: [] })
	setPlayerButtonVisible(false)
	closePopup()
	setState({ searching: true })
	activeSearch?.abort()
	activeSearch = new AbortController()
	const generation = ++searchGeneration

	try {
		const [allMaps, byArtist] = await Promise.all([
			searchBeatmapsets(query, activeSearch.signal),
			searchBeatmapsetsByArtist(artist, activeSearch.signal),
		])

		if (generation !== searchGeneration) return
		const matched = rankMatchingBeatmaps(artist, title, allMaps, durationSeconds)

		setState({ matchedMaps: matched, artistMaps: byArtist })
		if (matched.length > 0 || byArtist.length > 0) setPlayerButtonVisible(true)
	} catch (e) {
		if ((e as Error).name !== "AbortError") console.error("[spicetify-osu] Search failed:", e)
	} finally {
		if (generation === searchGeneration) setState({ searching: false })
	}
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

async function main() {
	while (!Spicetify?.Player?.data || !Spicetify?.LocalStorage) {
		await new Promise(r => setTimeout(r, 300))
	}

	let attempts = 0
	while (attempts++ < 20) {
		const bar = document.querySelector(".main-nowPlayingBar-extraControls")
			?? document.querySelector(".extra-controls-container")
		if (bar) break
		await new Promise(r => setTimeout(r, 500))
	}

	injectPlayerButton()
	startTracklistWatcher()
	Spicetify.Player.addEventListener("songchange", onSongChange)
	onSongChange()
}

main()
