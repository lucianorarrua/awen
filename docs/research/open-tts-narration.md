# Open text-to-speech for a single expressive narrator on a laptop CPU

> The shortlist has since been run and listened to. The results, which correct some of the expectations below, are in [voice-audition.md](voice-audition.md).

Research date: 2026-12-29. Sources are model cards, repositories, papers and licence files. Leaderboard positions and repository states are snapshots from that day. Nothing was installed, run or listened to: every quality statement below comes from someone else's measurement, and the choice still depends on an audition.

## Answer

**Audition ZONOS3-Mini, Libra-TTS and Ming-3.0-tts-0.5B, with Kokoro-82M as a low-cost baseline. Take word timestamps from a separate forced aligner, FuseAlign v2, run on each generated segment.**

- **ZONOS3-Mini** is the best match on paper. It can change delivery on a character range while keeping the voice, runs on CPU through a C++ runtime, and has Apache-2.0 weights. Its bundled voices are a licence risk, so use a reference recording we have rights to.
- **Libra-TTS** is the simplest match: one preset voice with 12 named styles, Apache-2.0, ONNX and GGUF on CPU. The origin of its voices is undocumented.
- **Ming-3.0-tts-0.5B** has the strongest independent listening result of any open model here with a licence that allows unrestricted commercial use (MIT). Its CPU speed is barely documented.

**Is the narrator requirement achievable on this hardware?** Making narration and dialogue sound different looks achievable. Making a change of speaker noticeable is plausible but unproven: no source tests whether listeners detect it with one synthetic voice. Generation time is not the obstacle. Published CPU figures for the two leading candidates imply roughly 3 to 14 hours for a 10-hour book, on other machines.

## 1. Candidates

### Shortlist

| | ZONOS3-Mini | Libra-TTS | Ming-3.0-tts-0.5B | Kokoro-82M (baseline) |
|---|---|---|---|---|
| Repository created | 2026-11-09 | 2026-11-19 | 2026-09-22; [announced 2026-10](https://github.com/inclusionAI/Ming-3.0-tts) | 2024-12-26 |
| Code licence | [MIT](https://github.com/Zyphra/ZONOS3-Mini/blob/main/LICENSE) | [Apache-2.0](https://github.com/ekambrar100/Libra-TTS) | [MIT](https://github.com/inclusionAI/Ming-3.0-tts) | [Apache-2.0](https://github.com/hexgrad/kokoro) |
| Weights licence | [Apache-2.0](https://huggingface.co/Zyphra/ZONOS3-Mini) | [Apache-2.0](https://huggingface.co/Ekam/Libra-TTS) | [MIT](https://huggingface.co/inclusionAI/Ming-3.0-tts-0.5B) | [Apache-2.0](https://huggingface.co/hexgrad/Kokoro-82M) |
| Commercial use | Weights yes; **bundled voices unclear** | Weights yes; voice origin undocumented | Yes | Yes |
| Size | [800M parameters, about 100M active](https://huggingface.co/Zyphra/ZONOS3-Mini) | [307M plus a 114M decoder](https://huggingface.co/Ekam/Libra-TTS) | [0.5B backbone](https://github.com/inclusionAI/Ming-3.0-tts), 2.96 GB checkpoint | [82M](https://huggingface.co/hexgrad/Kokoro-82M) |
| Same voice, different delivery | Emotion, pace, whisper, liveliness, emphasis, per request or character range | 12 styles plus slow/fast, per request | Emotion, or speed/pitch/volume, per request | Speed only |
| CPU route | [C++/ggml](https://github.com/Zyphra/ZONOS3-Mini/blob/main/servers/ggml/README.md) | [ONNX Runtime](https://huggingface.co/Ekam/Libra-TTS), [GGUF](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/community_models/libra_tts.md) | [GGUF](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/models/ming3_tts.md), [ONNX](https://huggingface.co/onnx-community/Ming-3.0-tts-0.5B-ONNX) | PyTorch, [ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) |

Creation dates come from the Hugging Face API (`https://huggingface.co/api/models/<id>`).

#### ZONOS3-Mini

**Control**
- The command line accepts [`--control` for a whole request and `--control-span START:END` for a character range](https://github.com/Zyphra/ZONOS3-Mini/blob/main/servers/ggml/README.md), so one sentence can hold narration and a quote without a cut.
- [Six moods ship as controls](https://github.com/Zyphra/ZONOS3-Mini/blob/main/docs/guide.md) (angry, happy, sad, calm, scared, confused), alongside whisper, pace, projection, liveliness and word emphasis.
- Pitch, age, gender and texture also move, but they alter the speaker embedding, so they apply to a whole request and shift the voice's identity. Small doses are a candidate way to mark characters.
- The makers call these [targets, not guarantees](https://www.zyphra.com/our-work/zonos3-mini), and note that pace can also change loudness and pitch.

**Stability**
- One generation can last [up to 10 minutes](https://huggingface.co/Zyphra/ZONOS3-Mini).
- Stacked controls held constant over 25-32 s passages [drifted upward in pitch in 19 of 24 takes](https://github.com/Zyphra/ZONOS3-Mini/blob/main/docs/guide.md). The default "steer then hold" setting brought that to 0 of 24.
- [One- and two-word texts often come out wrong](https://github.com/Zyphra/ZONOS3-Mini/blob/main/docs/features.md) unless a workaround is enabled. This matters for tags such as "he said".
- Users report [uneven volume](https://github.com/Zyphra/ZONOS3-Mini/issues/12) and [a silent output fixed by changing the seed](https://aifrontierpost.com/articles/zonos3-mini-voice-cloning-tts-tutorial/).

**Quality evidence**
- The [technical report](https://arxiv.org/abs/2611.16525) measures word error rate and voice similarity, not long-form narration. The model was not on either leaderboard checked below.

**Licence risk**
- Asked about commercial use of the bundled voices, a Zyphra author replied: ["I think we are going to license these under NC"](https://huggingface.co/Zyphra/ZONOS3-Mini/discussions/5). The [provenance question is still open](https://github.com/Zyphra/ZONOS3-Mini/issues/9).
- The way around it is voice cloning from a recording made or licensed for awen.

#### Libra-TTS

- Styles: [warm, cheerful, excited, sad, frightened, calm, serious, wry, tender, whispering, dramatic, documentary](https://huggingface.co/Ekam/Libra-TTS). There are eight preset voices and no documented voice cloning.
- Its author reports [1.64% English word error rate, against 1.80% for Kokoro](https://huggingface.co/Ekam/Libra-TTS). That measures intelligibility, not expressiveness. No independent listening test was found.
- A user reported missing words in longer text (Chinese). The author's advice was to [chunk one or two sentences at a time](https://huggingface.co/Ekam/Libra-TTS/discussions/1).
- Several users asked where the voices come from and whether commercial use is covered. [No maintainer answer was visible](https://github.com/ekambrar100/Libra-TTS/issues/3).

#### Ming-3.0-tts-0.5B

- Artificial Analysis gives it [Elo 1175 ± 11, fourth among open-weight models](https://artificialanalysis.ai/text-to-speech/leaderboard); the three entries above it have restricted licences. It is [first among open weights when every model clones the same voices](https://artificialanalysis.ai/text-to-speech/leaderboard/controlled-voice), at 1072 ± 12, level with Fish Audio Drama 3 within the margin.
- From one reference recording it accepts [an emotion label, or speed, pitch and volume](https://github.com/inclusionAI/Ming-3.0-tts). These are separate task modes that cannot be combined. Natural-language direction works best without a reference, so it does not suit a fixed narrator.
- Emotion is the weak point: [72% average accuracy on the standard test and 37% on the hard one](https://github.com/inclusionAI/Ming-3.0-tts). It drops when the words themselves carry no emotion.
- A built-in voice, `UK_George`, is [described as suited to audiobooks](https://github.com/inclusionAI/Ming-3.0-tts).

#### Kokoro-82M

- Included because it is fast, permissively licensed and has native English word timestamps. Its [pipeline takes a voice and a speed](https://github.com/hexgrad/kokoro), with no emotion or style input.
- It scores [1062 ± 10 on Artificial Analysis](https://artificialanalysis.ai/text-to-speech/leaderboard). In the narration category of [TTS Arena V2](https://tts-agi-tts-arena-v2.hf.space/leaderboard) it scored 1512 ± 29, level with Chatterbox at 1504 ± 26.
- It is [weaker on utterances under 10-20 tokens and rushes above 400](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md).

### Reserves

| Model | Why it is not in the first round |
|---|---|
| [Qwen3-TTS 1.7B CustomVoice](https://github.com/QwenLM/Qwen3-TTS) (2026-01, Apache-2.0) | Follows natural-language direction on fixed voices, but scores [932 ± 13](https://artificialanalysis.ai/text-to-speech/leaderboard), below Kokoro, and runs slower than real time on desktop CPUs (section 2). Libra is distilled from a fine-tuned version of it. |
| [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) (2026-04, Apache-2.0, 2B) | Good fit on control: clones a voice and accepts a style note such as "slightly faster, cheerful tone". It is heavy: [RTF about 1.76 on an M4 Pro GPU](https://github.com/OpenBMB/VoxCPM). No CPU figure found. First to add if the shortlist disappoints. |
| [NeuTTS-2E](https://github.com/neuphonic/neutts) (2026-07, Apache-2.0, 236M) | Four speakers with six emotions plus neutral, GGUF available. Gated download; no independent quality evidence found. |
| [Chatterbox and variants](https://github.com/resemble-ai/chatterbox) (from 2025-04, MIT) | The original has an exaggeration setting. Nano (110M) claims [3x real time on 8 CPU cores](https://huggingface.co/ResembleAI/chatterbox-nano) but documents only sound tags such as `[laugh]`. The original scores [1024 ± 11](https://artificialanalysis.ai/text-to-speech/leaderboard). Output carries an inaudible watermark. |
| [CosyVoice3](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) (2025-12, Apache-2.0) | Accepts emotion and speed instructions, but is slower than real time on a fast desktop CPU (section 2). |
| [MOSS-TTS v1.5](https://github.com/OpenMOSS/MOSS-TTS) (2026-05, Apache-2.0, about 8.5B) | Claims stable long-form speech and explicit pauses. Too large to be a first choice here; no CPU speed found. |

### Dropped

| Model | Reason |
|---|---|
| [Fish Audio Drama 3](https://huggingface.co/fishaudio/drama-3) | Top open-weight model (Elo 1285), but 35B parameters, and [commercial use is limited by revenue](https://huggingface.co/fishaudio/drama-3/blob/main/LICENSE). |
| [Fish Audio S2 Pro](https://huggingface.co/fishaudio/s2-pro), [OpenAudio S1-mini](https://huggingface.co/fishaudio/s1-mini) | Research and non-commercial weights licences respectively. |
| [Breeze TTS 2](https://huggingface.co/BreezeBlue/Breeze-TTS-2) | Non-commercial; requires an NVIDIA GPU. |
| [Higgs TTS 3](https://huggingface.co/bosonai/higgs-tts-3-4b) | Non-commercial apart from a creator exception; 4B. |
| [Kova TTS 1](https://huggingface.co/kova-ai/kova-tts-1) | Built for audiobooks with native word timestamps, but non-commercial and "CPU supported but slow". |
| [F5-TTS](https://huggingface.co/SWivid/F5-TTS) | Weights are CC-BY-NC-4.0. |
| [XTTS-v2](https://huggingface.co/coqui/XTTS-v2) | Licence covers [non-commercial use of the model and its outputs](https://huggingface.co/coqui/XTTS-v2/blob/main/LICENSE.txt); Elo 913. |
| [OmniVoice](https://huggingface.co/k2-fsa/OmniVoice) | Weights are CC-BY-NC. |
| [Voxtral 4B TTS](https://huggingface.co/mistralai/Voxtral-4B-TTS-2603) | Weights are CC-BY-NC-4.0. |
| [IndexTTS-2.5](https://huggingface.co/IndexTeam/IndexTTS-2.5) | Custom licence with [scale limits and a ban on improving other models](https://huggingface.co/IndexTeam/IndexTTS-2.5/blob/main/LICENSE); no CPU figure found. |
| [StyleTTS2](https://github.com/yl4579/StyleTTS2) | Pretrained weights carry disclosure and consent conditions; Elo 882. |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) | Very fast; no style control found. The maintained fork is GPL-3.0. |
| [Orpheus 3B](https://github.com/canopyai/Orpheus-TTS) | Older 3B model; a CPU route exists, but no speed figure was found. |
| [Dia](https://huggingface.co/nari-labs/Dia-1.6B), [Dia2](https://huggingface.co/nari-labs/Dia2-2B) | Built for two-speaker dialogue. Dia's voice changes on every run without a prompt or seed; Dia2 stops at 2 minutes. |
| [VibeVoice 1.5B](https://huggingface.co/microsoft/VibeVoice-1.5B) | Its card limits it to research purposes and advises against commercial use; Elo 957. |
| [Kyutai TTS 1.6B](https://huggingface.co/kyutai/tts-1.6b-en_fr), [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) | CC-BY-4.0. Pocket TTS is fast on CPU, but no style control was found. |
| [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) | Apache-2.0, very fast, Elo 1106, but no style control documented. A stronger plain-reading baseline than Kokoro if one is needed. |
| [NeuTTS Mini 1](https://github.com/neuphonic/neutts) | Timestamps every word, but no emotion control, and commercial use stops at USD 1M revenue. |
| [Caramel-2](https://huggingface.co/naklecha/caramel-2) | Six tones, but tested only on Apple Silicon, with 8.5% word errors on long replies. |
| [ZONOS3-Small](https://huggingface.co/Zyphra/ZONOS3-Small) | 61B parameters; its own card recommends Mini for laptops. |

## 2. Speed on CPU

RTF is generation time divided by audio duration; lower is faster. "10 h book" is RTF × 10, **an estimate for the machine listed, not for the i7-13620H**. No source measured that processor.

| Model | Published measurement | RTF | 10 h book (estimate) |
|---|---|---:|---:|
| ZONOS3-Mini | [8-vCPU Intel Xeon, 33.1 s clip](https://github.com/Zyphra/ZONOS3-Mini/pull/17) | 0.32 | 3.2 h |
| ZONOS3-Mini | [Apple M3, 8 threads, paragraph in 6 chunks](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/models/zonos3.md) | 0.49 | 4.9 h |
| ZONOS3-Mini | [4-core AMD EPYC, no GPU](https://aifrontierpost.com/articles/zonos3-mini-voice-cloning-tts-tutorial/): model 0.40 plus decoder 0.96 | about 1.36 | about 14 h |
| Libra-TTS | [Mac CPU, ONNX, 2.4x real time](https://huggingface.co/Ekam/Libra-TTS) | 0.42 | 4.2 h |
| Libra-TTS | [Ryzen 9 9950X3D, 8 threads, 390 s of audio](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/community_models/libra_tts.md) | 0.58 | 5.8 h |
| Libra-TTS | [Ryzen 9 5950X, 8 threads, 4 s sentence](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/community_models/libra_tts.md) | 0.98 | 9.8 h |
| Ming-3.0-tts-0.5B | [Apple M4 Max CPU, LiteRT, 8.7 s clip, loading included](https://huggingface.co/litert-community/Ming-3.0-tts-0.5B) | 1.11 | 11 h (rough: one short clip) |
| Kokoro-82M | [Ryzen 9 7900X, 8 threads](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/reports/cpu_optimized_validation.md) | 0.17-0.21 | about 2 h |
| Qwen3-TTS 1.7B (Base) | [Ryzen 9 5950X, AVX2](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/models/qwen3_tts.md) | 1.7-2.5 | 17-25 h |
| CosyVoice3 | [Ryzen 9 7900X, 8 threads](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/reports/cpu_optimized_validation.md) | 1.3-1.6 | 13-16 h |
| Chatterbox-Nano | [8 cores, model not stated](https://huggingface.co/ResembleAI/chatterbox-nano) | about 0.33 | 3.3 h |
| VoxCPM2, NeuTTS-2E, MOSS-TTS v1.5 | None found | n/a | **Must be measured** |

Points that affect the estimate:

- **The target laptop must be measured.** It mixes fast and slow cores and may slow down under sustained load; the tests above are mostly short.
- **Steering cost on CPU is not published.** Neither is the cost of retries, which any quality check will cause.
- **Memory looks fine** against 12 GB free: about [2 GiB for ZONOS3-Mini](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/models/zonos3.md) and [3 GiB for Libra](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/community_models/libra_tts.md).
- **The Intel integrated GPU may help ZONOS3-Mini.** The runtime can [select Intel integrated GPUs through Vulkan](https://github.com/Zyphra/ZONOS3-Mini/blob/main/servers/ggml/README.md). On an AMD integrated GPU this [cut RTF from 0.96 to 0.55](https://github.com/Zyphra/ZONOS3-Mini/pull/2). No result for this laptop's graphics was found.
- **Use Zyphra's own runtime for the audition.** The audio.cpp port [does not implement emotion or steering](https://github.com/0xShug0/audio.cpp/blob/HEAD/docs/models/zonos3.md).
- **OpenVINO:** no official OpenVINO build was found for the shortlist.

## 3. Word timestamps

### Native

- **Kokoro**: English tokens carry [start and end times derived from predicted durations](https://github.com/hexgrad/kokoro/blob/main/kokoro/pipeline.py).
- **Kova, NeuTTS Mini 1 and Dia2** also emit them, but were dropped above.
- **ZONOS3-Mini, Libra and Ming**: no word-timestamp output is documented for ordinary generation. They need an aligner.

### Forced aligners for known text

Accuracy is the share of words with a boundary off by more than 50 ms, from the [FuseAlign paper](https://arxiv.org/abs/2609.33650), using hand-corrected transcripts. TIMIT is clean read speech, the closest match to narration. Lower is better.

| Aligner | Code licence | Model licence | TIMIT | Buckeye | CPU cost |
|---|---|---|---:|---:|---|
| [FuseAlign v2, Zyphra reproduction](https://huggingface.co/Zyphra/zyphra-fusealign-v2) | Apache-2.0 | Apache-2.0 | 7.45%* | 7.15%* | [0.55 s per TIMIT clip, 16 threads](https://github.com/Zyphra/fusealign-multilingual) |
| [Montreal Forced Aligner](https://github.com/MontrealCorpusTools/Montreal-Forced-Aligner) | MIT | [CC-BY-4.0](https://github.com/MontrealCorpusTools/mfa-models) | 17.08% | 21.93% | Runs on CPU; no figure found |
| [Qwen3-ForcedAligner-0.6B](https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B) | Apache-2.0 | Apache-2.0 | 20.17%* | 24.60%* | No figure found |
| [torchaudio MMS_FA](https://docs.pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html) | BSD-2-Clause | **CC-BY-NC-4.0** | 47.96% | 50.26% | No figure found |
| [WhisperX](https://github.com/m-bain/whisperX) aligner | BSD-2-Clause | Depends on the chosen model | 65.16% | 64.76% | No figure found |

\* From [Zyphra's own evaluation](https://github.com/Zyphra/fusealign-multilingual), not the paper, so not strictly comparable with the unmarked rows.

- **MFA is the independent alternative.** Its 2026 paper reports [91.6% of TIMIT words within 50 ms, against 63.7% for MMS, 38.2% for NeMo and 15.6% for WhisperX](https://arxiv.org/abs/2606.18466). That paper is by MFA's authors, but the FuseAlign paper ranks MFA above MMS and WhisperX on the same corpora.
- **[ctc-forced-aligner](https://github.com/MahmoudAshraf97/ctc-forced-aligner)** has BSD-2-Clause code, but its default model is [CC-BY-NC-4.0](https://huggingface.co/MahmoudAshraf/mms-300m-1130-forced-aligner). Avoid that default if awen may become a product.
- **NeMo Forced Aligner** gives [word timestamps and can run on CPU](https://docs.nvidia.com/nemo-framework/user-guide/latest/nemotoolkit/tools/nemo_forced_aligner.html), with lower measured accuracy.
- **[aeneas](https://github.com/readbeyond/aeneas)** is AGPL-3.0, which is awkward for a future product.

### Recommendation

Align each generated segment, not the finished chapter.

- The pipeline already knows each segment's text, and its position from the lengths of the preceding audio. Errors cannot spread, and sentence-level sync works even if word alignment fails.
- FuseAlign treats [recordings over 30 s as long-form and by default runs Whisper to anchor them](https://github.com/Zyphra/fusealign-multilingual). Shorter segments avoid that step.
- **Estimated cost: about 2 hours per 10-hour book.** TIMIT clips average about 3 s ([5.38 h](https://arxiv.org/abs/2606.18466) over [6,300 clips](https://github.com/Zyphra/fusealign-multilingual)), so 0.55 s per clip is an RTF near 0.18. The source does not name the CPU.
- FuseAlign also returns a [presence score per word](https://huggingface.co/Zyphra/zyphra-fusealign-v2), which could flag words the narrator skipped.
- Numbers and abbreviations need a map between the displayed text and the spoken text. Keep it in the pipeline, whatever the aligner.

These aligners were measured on human speech. Accuracy on synthetic narration was not found.

## 4. Marking dialogue and speaker changes with one voice

### What human narrators do

An analysis of aligned books and audiobooks found that readers [use higher pitch for dialogue and lower pitch for description](https://arxiv.org/abs/2310.06930). In 52 of 62 books, female characters were read at a higher average pitch than male ones. Small, consistent pitch and delivery offsets therefore imitate real practice.

No listening study was found on whether people detect a speaker change under these conditions. That is the main unknown, and the audition should test it directly.

### Techniques

| Technique | Available in | Risk |
|---|---|---|
| Style on a character range, sentence generated whole | ZONOS3-Mini | Effects can run past the range; [whisper and anger carry on](https://github.com/Zyphra/ZONOS3-Mini/blob/main/docs/guide.md) |
| Style per segment, split at the quotes | All three | Joins may be audible; very short segments are fragile |
| Small voice shift per character | ZONOS3-Mini (pitch, age, texture), Ming (low/medium/high pitch) | Too much sounds like a different narrator |
| Reference clips of one person in different styles | ZONOS3-Mini, Ming, VoxCPM2 | Needs recordings with rights; voice match between clips is unmeasured |
| Short pause around a change of speaker | Any, inserted by the pipeline | Too many pauses slow the reading |
| Pitch or tempo change after generation | Any | Can sound processed; do it before alignment |

A sensible starting design, to be tested:

1. Keep a neutral narrator setting for all non-quoted text.
2. Give each main character a fixed small offset, reused across the book. Minor characters share a generic dialogue setting.
3. Apply emotion only when the text states it ("she whispered"), at low strength.
4. Add a brief pause when the speaker changes with no narration in between.

For awen, define this in the domain as delivery intent (narration, dialogue, character, emotion) and let each adapter translate it. The models' controls are too different to share a lower-level interface.

### Who is speaking

Detecting quoted text is mostly a punctuation problem. Naming the speaker is harder.

| System | Accuracy on the PDNC novel corpus | Licence | Cost |
|---|---|---|---|
| [BookNLP](https://github.com/booknlp/booknlp), as shipped | [42% end to end; 61% with candidates limited to resolved characters](https://arxiv.org/abs/2307.03734) | MIT | [3.6-15.4 min per book on a 2019 laptop CPU](https://github.com/booknlp/booknlp) |
| BookNLP retrained on PDNC | [78.5%](https://arxiv.org/abs/2608.02359) | Not checked | Not reported |
| Llama-3-8B prompting | [89.8%](https://arxiv.org/abs/2608.02359) | Model licence applies | Up to about an hour per novel on a GPU |
| [ModernBookNLP](https://github.com/gasmichel/ModernBookNLP_QA) (2026) | [94.5% overall; 99.3% explicit, 89.3% implicit](https://arxiv.org/abs/2608.02359) | **No licence file detected** | CPU time not reported |

- **Read 94.5% with care.** That test supplies the character list. Without one, on LitBank, ModernBookNLP scores [77.5 against 68.1 for BookNLP](https://arxiv.org/abs/2608.02359) on a different metric (CoNLL F1).
- **Errors concentrate where help is most needed**: untagged back-and-forth dialogue is the weakest category for every system.
- **These are classic novels.** The authors say it is [unclear how results carry over to contemporary fiction](https://arxiv.org/abs/2608.02359).
- **The PDNC data is [CC-BY-4.0](https://github.com/Priya22/project-dialogism-novel-corpus)**, so it can serve as a test set.
- **A wrong character voice may be worse than none.** Use a character offset only when attribution is confident; otherwise fall back to generic dialogue. In a two-person exchange, marking that the speaker changed is easier than naming them.

## 5. Existing projects worth learning from

| Project | Licence | What it solves | What is missing for awen |
|---|---|---|---|
| [abogen](https://github.com/denizsafak/abogen) | MIT | EPUB input, Kokoro, word-level subtitles, [EPUB 3 media overlay export](https://github.com/denizsafak/abogen/blob/HEAD/abogen/epub3/exporter.py), [rule-based speaker detection](https://github.com/denizsafak/abogen/blob/HEAD/abogen/speaker_analysis.py) | One narrator with varied delivery |
| [tts-audiobook-tool](https://github.com/zeropointnine/tts-audiobook-tool) | MIT | Many models including ZONOS3-Mini, speech-to-text checks on output, word timings, synced browser reader, LLM speaker attribution | Maps characters to different voices, not one narrator |
| [ebook2audiobook](https://github.com/DrewThomasson/ebook2audiobook) | Apache-2.0 | Wide format and model support; [inline pause, voice and emotion tags, the last for Zonos2/3 only](https://github.com/DrewThomasson/ebook2audiobook) | Word timestamps not found in its README |
| [Pandrator](https://github.com/lukaszliniewicz/Pandrator) | MIT | Character voices and delivery directions, alignment through audio.cpp | Desktop app, not a library |
| [autiobook](https://github.com/khimaros/autiobook) | GPL-3.0 | Phrase-level EPUB 3 read-along, per-emotion variants of a voice, resumable runs | Copyleft; full cast rather than one narrator |
| [audiobook-creator](https://github.com/prakharsr/audiobook-creator) | GPL-3.0 | LLM character identification; a mode with one voice for narration and another for dialogue | Copyleft; recommended path needs a GPU |
| [Storyteller](https://github.com/smoores-dev/storyteller) | MIT | Aligns existing audiobooks to EPUBs and [writes media overlays](https://storyteller-platform.dev/docs/the-algorithm) | Does not generate speech |
| [audio.cpp](https://github.com/0xShug0/audio.cpp) | Apache-2.0; models keep their own | One CPU runtime for Libra, Ming, Kokoro, Qwen3-TTS and an aligner; reports RTF | No ZONOS3 steering |

Descriptions come from READMEs and file listings; the code was not reviewed in depth. None was found that gives one narrator a distinct delivery per character, so that part is awen's to build. The most useful pieces to study are abogen's EPUB 3 export, tts-audiobook-tool's check-and-retry loop, and audio.cpp as a shared adapter for several models.

## 6. Audition

### Models

1. **ZONOS3-Mini**, Zyphra's C++ runtime, with a reference voice we have rights to. A bundled voice is acceptable for a private test only.
2. **Libra-TTS**, ONNX or GGUF, one voice throughout.
3. **Ming-3.0-tts-0.5B**, GGUF through audio.cpp.

Generate the same passage once with Kokoro as the baseline. If the shortlist does not clearly beat it on dialogue, expressiveness is not worth its cost. If all three fail, try VoxCPM2 next.

### Passage

Use 500-700 words (about 3-4 minutes) of public-domain fiction containing:

- a paragraph of plain narration;
- two characters talking, with explicit tags ("said X");
- at least six consecutive turns **without** tags;
- a quote interrupted by narration ("Yes," he said, "but not today.");
- one stated emotion, such as a whisper or anger;
- a one-word reply, a number and an unusual name.

Mark speakers and delivery by hand. This tests the voice, not the attribution software.

### Versions

For each model, generate: **A**, flat, with no markup; **B**, narration against generic dialogue; **C**, narration plus a separate offset per character. Keep voice and settings fixed, with three seeds each.

### What to measure

| Question | Measure | Suggested bar |
|---|---|---|
| Is dialogue distinguishable? | Listener, without the text, marks each phrase as narration or dialogue | 90% correct |
| Are speaker changes noticed? | Listener signals each change in the untagged turns | 80% noticed, few false alarms |
| Is it still one narrator? | "Same person reading?" for each clip | Yes for all |
| Is it pleasant? | Blind ranking of all versions; "would you listen for an hour?" | Beats the baseline |
| Is it faithful? | Compare a transcript with the text: missing, added or wrong words | No skipped sentences |
| Is it stable? | One full chapter of the winner: drift in voice, volume, pace | No audible drift |
| Is it affordable? | RTF including retries, peak memory, a 30-minute sustained run | User decides |
| Do timestamps work? | Check 50 word starts by ear or waveform, including joins | 95% within 100 ms |

The bars are proposals, not published standards. Use at least two listeners who have not seen the text, ideally including a language learner. Version C passing the speaker-change test is the deciding result.

## Not confirmed

- Speed of any candidate on the i7-13620H, or on its integrated graphics.
- CPU cost of ZONOS3-Mini's steering, and Ming's sustained CPU speed.
- Independent listening results for ZONOS3-Mini or Libra-TTS. Neither appeared on Artificial Analysis or in the TTS Arena V2 data on the research date.
- Quality of any shortlisted model over a whole book. The leaderboards compare short clips.
- Whether listeners notice speaker changes from one synthetic voice.
- Licence and origin of the voices bundled with ZONOS3-Mini and Libra-TTS.
- Whether ModernBookNLP may be reused, since no licence was detected.
- Alignment accuracy on synthetic speech.
