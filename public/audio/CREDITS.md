# Audio credits

**Every sound in Kai Po Che is original and synthesised at run time with the Web Audio API.**
There are no audio samples, no film songs and no copyrighted recordings in this repository.

| What | How it is made | Where |
|---|---|---|
| Dhol + tasha groove, bass, drone | oscillators with pitch drops, filtered noise, a 16-step sequencer | `public/js/host/audio/music.js`, `synth.js` |
| Shehnai-like lead | saw + square through two band-pass "nasal" filters, delayed vibrato, original pentatonic phrases | `synth.js` (`shehnai`) |
| Wind, pench screech, storm roar, city air | looped noise through filters that follow the game state | `public/js/host/audio.js` |
| Cuts, whooshes, fireworks, thunder, horns, roar, chimes, heartbeat | oscillators + filtered noise | `synth.js` |
| "KAI PO CHE!" / "LAPET!" crowd shouts, cheers | detuned saw "voices" through moving formant filters with noise consonants | `synth.js` (`shout`, `cheer`) |

Mixer: music, SFX and voice buses → compressor → soft clipper (hard ceiling 0.96) → master volume
(`public/js/host/audio/graph.js`), so the output cannot clip on venue speakers.

## Optional: record your own shouts

The synthesised crowd works out of the box, but real voices are funnier. Get the team (or the room) to shout
into a phone before the demo:

1. Record short clips (about 1 second each, trimmed tight): 3–4 takes of "KAI PO CHE!", 3 of "LAPET!",
   and optionally a crowd cheer.
2. Save them in this folder as `kaipoche1.webm`, `kaipoche2.webm`, …, `lapet1.webm`, …, `cheer1.webm`
   (`.webm`, `.mp3`, `.m4a`, `.ogg` or `.wav` all work; names must start with `kaipoche`, `lapet` or `cheer`).
3. List the files in [`voices.json`](voices.json):

   ```json
   { "files": ["kaipoche1.webm", "kaipoche2.webm", "lapet1.webm", "cheer1.webm"] }
   ```

4. Reload the big screen. Listed clips replace the synthesised shout for that category and are played with a
   random pitch shift and stereo position per cut.

Only add recordings you made yourselves (or CC0 material) and note them here:

| File | Recorded by | Licence |
|---|---|---|
| *(none yet)* | | |
