# Voice audition

Run and listened to on 2026-12-29 and 30, following the shortlist in [open-tts-narration.md](open-tts-narration.md). It supports [ADR 0007](../adr/0007-narrate-with-zonos3-mini.md) and [ADR 0008](../adr/0008-a-cast-instead-of-one-voice.md).

**Read the listening results with care: there was one listener, the clips were short, and the models were not hidden.** Everything measured comes from one laptop: Intel i7-13620H, no graphics card, six threads on the fast cores at low priority, with the machine in use.

## Speed

RTF is generation time divided by audio duration. "13 h book" multiplies it out and is an estimate: nothing longer than about four minutes was generated.

| Model | What was read | RTF | 13 h book | Peak memory |
|---|---|---:|---:|---:|
| ZONOS3-Mini, small decoder | Plain nonfiction, 4 voices | 0.42-0.50 | 5-7 h | not measured |
| ZONOS3-Mini, small decoder | Story with delivery controls | 0.65-0.93 | 8-12 h | 2.2 GB |
| ZONOS3-Mini, full decoder | Plain nonfiction | 1.66 | 22 h | not measured |
| ZONOS3-Mini, full decoder | Story with a cast and delivery | 1.45-2.59 | 19-34 h | 7.8 GB |
| Kokoro-82M, ONNX Runtime | Plain nonfiction | 0.23-0.26 | 3 h | about 1 GB |
| Kokoro-82M, audio.cpp | Story | 0.74-0.87 | 10-11 h | 1.8 GB |
| Libra-TTS, audio.cpp | Story | 3.6-4.7 | 47-60 h | 3.4 GB |
| Ming-3.0-tts-0.5B, audio.cpp | Story | 5.8-6.3 | 75-81 h | 2.2 GB |

- **The runtime matters as much as the model.** Kokoro was more than twice as fast in ONNX Runtime as in audio.cpp. Libra and Ming were only tried in audio.cpp, so another runtime might do better.
- **The processor reached 95 °C.** A run of several hours may be slower than these short ones.
- **Load changes the numbers.** Clips made while other work was running are left out of the table: one of Ming's took 14 times its length, and two of ZONOS3-Mini's, made side by side on three threads each, ran at 0.96 (small decoder) and 2.31 (full).

## What was heard

- **Kokoro** was preferred at first, for a clear narrator that suited the part. For stories it lost once ZONOS3-Mini was given better voices and settings, because Kokoro does not change delivery at all. For nonfiction its `af_heart` was liked as much as ZONOS3-Mini's Thaddeus.
- **ZONOS3-Mini** won for a story with characters, and Rupert won for plain nonfiction. The female voices were added afterwards: Savannah and Imogen were both liked, and Savannah was chosen for nonfiction.
- **The full decoder** sounded slightly clearer than the small one, not enough to be worth three times the wait by default.

## Settings that worked for ZONOS3-Mini

**Voice.** Cloning from the voice's reference codes (`speaker_mode: "reference"`), which is the more faithful mode.

**Delivery.** Gentle doses, one control per line, sounded natural:

| Delivery | Control and dose |
|---|---|
| Neutral dialogue | `delivery.conversational` 2 |
| Calm | `emotions.serene` 3 |
| Happy | `emotions.happy` 2.5 |
| Sad | `emotions.sad` 4 |
| Scared | `emotions.scared` 7 |
| Angry | `emotions.angry` 3 |

**Volume.** Each passage was levelled to -20 LUFS, with a small offset for its delivery: +2 dB angry, -1 dB scared, -2 dB sad, -4 dB whispered. That brought the loudest moment from 9.8 dB above the middle of the clip down to 5.6 dB, close to Kokoro's 6.5 dB.

## Settings that failed

- **Stacking controls.** Anger with added loudness and excitement came out as an unnatural shout.
- **Bending one voice into several characters**, with pitch, age and sex controls on top of an emotion, made the model add and drop words: 4% and 14% of the text differed. The other five ZONOS3-Mini versions of that scene had 0%.
- **The whisper control in reference mode** barely does anything, as the next table shows.

## Whispering

How much of the line is voiced; a real whisper is close to none.

| Method | Voiced |
|---|---:|
| Normal voice | 76% |
| `delivery.whisper` 2 or 3, reference mode | 62-71% |
| `delivery.whisper` 2, embedding mode, `controls_cfg_scale` 2 | 32-38% |
| Normal voice, resynthesized without voicing (WORLD vocoder) | 3% |
| The last two combined | 0% |

The combined method was heard as a full whisper, and the third row as speaking quietly. Both are useful: the first for "she whispered", the other for "he said quietly". The third row runs the model twice, so those lines take about twice as long.

## Checking the text

Each clip was transcribed with Parakeet TDT 0.6B v3 and compared with the text. It caught the added and dropped words above. Many of the differences it reports are only spelling, such as "sixpence" and "six pence" or an unusual surname, so a pipeline has to forgive those or it will redo good audio.

## Versions

- ZONOS3-Mini at `9d9dfaa`, native ggml server, with `backbone-ptq.gguf`, `steer.gguf`, and `zac-keep2.gguf` (small decoder) or `zac.gguf` (full decoder).
- audio.cpp at `37e9723`; Kokoro v1.0 through `kokoro-onnx`.

## Not tested

- A whole chapter or book: drift in voice, volume or pace over hours.
- Placing sentences in the audio. ZONOS3-Mini gives no timings, and FuseAlign v2, the intended aligner, has not been run.
- Whether a listener notices every change of speaker in dialogue without tags.
- Books with children, or with more characters than there are good voices.
