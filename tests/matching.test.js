const test = require("node:test")
const assert = require("node:assert/strict")
require("ts-node/register/transpile-only")

const { beatmapMatchScore, normalizeText, normalizeTitle, rankMatchingBeatmaps } = require("../src/matching.ts")
const { escapeHtml } = require("../src/dom.ts")

function map(overrides = {}) {
  return {
    id: 1, title: "Unwelcome School", artist: "Mitsukiyo", creator: "mapper",
    status: "ranked", play_count: 1, favourite_count: 1, bpm: 180,
    covers: { list: "", card: "", cover: "" }, beatmaps: [{ total_length: 120 }],
    ...overrides,
  }
}

test("normalizeText gère accents, ponctuation et esperluette", () => {
  assert.equal(normalizeText("  Café & Crème!  "), "cafe and creme")
})

test("normalizeTitle retire featuring et variantes commerciales", () => {
  assert.equal(normalizeTitle("Song (Remastered) feat. Guest"), "song")
})

test("un artiste identique ne suffit jamais si le titre diffère", () => {
  assert.equal(beatmapMatchScore("Mitsukiyo", "Constant Moderato", map()), 0)
})

test("une correspondance exacte est classée avant une probable", () => {
  const results = rankMatchingBeatmaps("Mitsukiyo", "Unwelcome School", [
    map({ id: 2, title: "Unwelcome School Remix", artist: "Mitsukiyo" }),
    map({ id: 1 }),
  ], 121)
  assert.equal(results[0].id, 1)
  assert.equal(results[0]._matchConfidence, "exact")
})

test("un titre générique d’un mot doit correspondre exactement", () => {
  assert.equal(beatmapMatchScore("Artist", "Fire", map({ title: "Fireworks", artist: "Artist" })), 0)
})

test("escapeHtml neutralise les métadonnées externes", () => {
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;")
})
