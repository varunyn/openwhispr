/**
 * Pure input-selection policy for post-meeting diarization.
 *
 * A meeting session records two parallel raw PCM captures: the system-audio
 * tap (calls) and the microphone (in-person sessions, or hybrid calls when
 * `sharedMic` is enabled). Solo calls diarize the system channel and delete
 * the mic capture; hybrid calls with `sharedMic` keep both so the mic track
 * can be diarized alongside system audio.
 */
function resolveDiarizationInput({
  systemPcmPath = null,
  micPcmPath = null,
  systemAudioHeard = false,
  sharedMic = false,
  systemStartedAt = null,
  micStartedAt = null,
} = {}) {
  if (systemAudioHeard || !micPcmPath) {
    const keepSecondaryMic = Boolean(systemAudioHeard && sharedMic && micPcmPath);
    return {
      pcmPath: systemPcmPath,
      startedAt: systemStartedAt,
      diarizedSource: "system",
      ...(keepSecondaryMic && {
        secondaryMicInput: {
          pcmPath: micPcmPath,
          startedAt: micStartedAt,
        },
      }),
      cleanupPcmPaths: !keepSecondaryMic && micPcmPath ? [micPcmPath] : [],
    };
  }

  return {
    pcmPath: micPcmPath,
    startedAt: micStartedAt,
    diarizedSource: "mic",
    cleanupPcmPaths: systemPcmPath ? [systemPcmPath] : [],
  };
}

function normalizeMeetingDiarizationTimestamps(segments, startedAt) {
  return segments.map((segment) => ({
    ...segment,
    ...(Number.isFinite(segment.endTimestamp)
      ? {
          endTimestamp:
            segment.endTimestamp > 1e9 && startedAt > 1e9
              ? (segment.endTimestamp - startedAt) / 1000
              : segment.endTimestamp,
        }
      : {}),
    timestamp: Number.isFinite(segment.timestamp)
      ? segment.timestamp > 1e9 && startedAt > 1e9
        ? (segment.timestamp - startedAt) / 1000
        : segment.timestamp
      : undefined,
  }));
}

const SUSTAINED_SYSTEM_AUDIO_MS = 2000;
const SYSTEM_AUDIO_SILENCE_RESET_MS = 3000;

function createSustainedSystemAudioDetector({
  confirmMs = SUSTAINED_SYSTEM_AUDIO_MS,
  silenceResetMs = SYSTEM_AUDIO_SILENCE_RESET_MS,
} = {}) {
  let accumulatedMs = 0;
  let lastAudibleEndMs = null;

  return {
    recordChunk({ audible, durationMs = 100, timestampMs = Date.now() }) {
      const spanMs = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
      if (audible) {
        if (lastAudibleEndMs !== null && timestampMs - lastAudibleEndMs > silenceResetMs) {
          accumulatedMs = 0;
        }
        accumulatedMs += spanMs;
        lastAudibleEndMs = timestampMs + spanMs;
        return accumulatedMs >= confirmMs;
      }

      if (lastAudibleEndMs !== null && timestampMs - lastAudibleEndMs > silenceResetMs) {
        accumulatedMs = 0;
        lastAudibleEndMs = null;
      }
      return accumulatedMs >= confirmMs;
    },
    reset() {
      accumulatedMs = 0;
      lastAudibleEndMs = null;
    },
  };
}

module.exports = {
  resolveDiarizationInput,
  normalizeMeetingDiarizationTimestamps,
  createSustainedSystemAudioDetector,
};
