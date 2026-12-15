import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slides } from '../../docs/presentation/showcase/story.mjs';

const source = new URL('../../docs/presentation/showcase/', import.meta.url);
const work = await mkdtemp(join(tmpdir(), 'dabino-voice-'));
const assets = new URL('assets/', source);
await mkdir(assets, { recursive: true });

try {
  const lines = slides.map(({ voice }) => voice);
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()',
    '$voice.SelectVoice("Microsoft Zira Desktop")',
    '$voice.Rate = 2',
    '$work = $env:DABINO_VOICE_TEMP',
    '$lines = Get-Content -Raw -LiteralPath (Join-Path $work "lines.json") | ConvertFrom-Json',
    'for ($i=0; $i -lt $lines.Count; $i++) {',
    '  $voice.SetOutputToWaveFile((Join-Path $work "$i.wav"))',
    '  $voice.Speak($lines[$i])',
    '  $voice.SetOutputToNull()',
    '}',
  ].join('\n');
  await writeFile(join(work, 'lines.json'), JSON.stringify(lines));
  await writeFile(join(work, 'speech.ps1'), script);
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(work, 'speech.ps1')], {
    env: { ...process.env, DABINO_VOICE_TEMP: work }, stdio: 'inherit',
  });
  const timing = lines.map((voice, i) => {
    const raw = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(work, i + '.wav')], { encoding: 'utf8' }));
    const duration = Math.ceil((raw + 0.9) * 24) / 24;
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', join(work, i + '.wav'), '-af',
      'adelay=350,apad', '-t', duration.toFixed(5), '-ar', '48000', '-ac', '1', join(work, 'padded-' + i + '.wav')]);
    return { duration, voice };
  });
  const concat = timing.map((_, i) => "file 'padded-" + i + ".wav'").join('\n');
  await writeFile(join(work, 'concat.txt'), concat);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(work, 'concat.txt'),
    '-af', 'loudnorm=I=-17:TP=-2:LRA=8', '-b:a', '128k', fileURLToPath(new URL('narration.mp3', assets))]);
  await writeFile(new URL('timing.json', source), JSON.stringify(timing, null, 2) + '\n');
} finally {
  await rm(work, { recursive: true, force: true });
}
