import * as constants from "./constants.js";

export const FALLING_ASLEEP_MS = 60_000;
export const SLEEP_THRESHOLD_FRACTION = 0.01;
const RECOVERY_THRESHOLD_FRACTION = 0.02;

// Energy units per second. Keep environment tuning here; future hotels can
// supply a different target and rate without changing the simulation loop.
export function getSleepParameters(gameState) {
    const type = gameState.getCurrentPosition()?.transporttype;
    const max = gameState.getMaxEnergy();
    if (type === constants.TRANSPORT_TYPE.TRAIN) {
        return { wakeTargetEnergy: max * 0.7, sleepRecoveryRate: 0.35 };
    }
    if (type === constants.TRANSPORT_TYPE.STATION) {
        return { wakeTargetEnergy: max * 0.8, sleepRecoveryRate: 0.5 };
    }
    return { wakeTargetEnergy: max * 0.6, sleepRecoveryRate: 0.25 };
}

export function getThreshold(gameState) {
    return gameState.getMaxEnergy() * SLEEP_THRESHOLD_FRACTION;
}

export function startFallingAsleep(gameState, at, voluntary = false) {
    gameState.setSleepStatus({ phase: "fallingAsleep", phaseStartedAt: at, voluntary });
}

export function wake(gameState, at) {
    gameState.setSleepStatus({ phase: "awake" });
    if (gameState.getEnergy() <= getThreshold(gameState)) startFallingAsleep(gameState, at);
}

export function refresh(gameState, at) {
    const status = gameState.getSleepStatus();
    if (status.phase === "awake" && gameState.getEnergy() <= getThreshold(gameState)) {
        startFallingAsleep(gameState, at);
    } else if (status.phase === "fallingAsleep" && !status.voluntary
        && gameState.getEnergy() >= gameState.getMaxEnergy() * RECOVERY_THRESHOLD_FRACTION) {
        gameState.setSleepStatus({ phase: "awake" });
    }
}

export function fallAsleep(gameState, at) {
    const { wakeTargetEnergy, sleepRecoveryRate } = getSleepParameters(gameState);
    gameState.setSleepStatus({
        phase: "asleep", phaseStartedAt: at,
        expectedAwakeTime: at + Math.max(0, wakeTargetEnergy - gameState.getEnergy()) / sleepRecoveryRate * 1000
    });
}

export function getNextEvent(gameState, at, awakeRate) {
    const status = gameState.getSleepStatus();
    if (status.phase === "fallingAsleep") {
        const completion = status.phaseStartedAt + FALLING_ASLEEP_MS;
        const recovery = !status.voluntary && awakeRate > 0
            ? at + Math.max(0, gameState.getMaxEnergy() * RECOVERY_THRESHOLD_FRACTION - gameState.getEnergy()) / awakeRate * 1000
            : Infinity;
        return recovery < completion ? { at: recovery, type: "recover" } : { at: completion, type: "sleep" };
    }
    if (status.phase === "asleep") return { at: status.expectedAwakeTime, type: "wake" };
    return { at: awakeRate < 0
        ? at + Math.max(0, gameState.getEnergy() - getThreshold(gameState)) / -awakeRate * 1000
        : Infinity, type: "drowsy" };
}

export function getProgress(gameState, now) {
    const status = gameState.getSleepStatus();
    return status.phase === "asleep" ? 1 : status.phase === "fallingAsleep"
        ? Math.min(1, Math.max(0, (now - status.phaseStartedAt) / FALLING_ASLEEP_MS)) : 0;
}

export function render(gameState, now) {
    const overlay = document.getElementById("_sleepoverlay");
    const button = document.getElementById("_sleepbutton");
    if (!overlay || !button) return;
    const status = gameState.getSleepStatus();
    const started = gameState.getCurrentPosition() !== null;
    const asleep = started && status.phase === "asleep";
    overlay.hidden = !started || status.phase === "awake";
    overlay.style.backgroundColor = `rgba(0, 0, 0, ${getProgress(gameState, now) * 1})`;
    overlay.classList.toggle("asleep", asleep);
    document.getElementById("_tables").inert = asleep;
    let dev = gameState.getSettings().developer;
    document.getElementById("_sleepmessage").textContent = asleep
        ? (dev ? `Spíš. Probuzení přibližně v ${new Date(status.expectedAwakeTime).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" })}.`: "Spíš")
        : "Usínáš";
    document.getElementById("_wakebutton").hidden = !asleep;
    const sleepControl = {
        awake: { icon: "☀", label: "Jít spát" },
        fallingAsleep: { icon: "🌓", label: "Usínání" },
        asleep: { icon: "🌕", label: "Spíte" }
    }[status.phase] || { icon: "☀", label: "Jít spát" };
    button.textContent = sleepControl.icon;
    button.dataset.phase = status.phase;
    button.setAttribute("aria-label", sleepControl.label);
    button.title = sleepControl.label;
    button.disabled = !started || status.phase !== "awake";
}
