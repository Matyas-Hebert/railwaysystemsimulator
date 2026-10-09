import * as energy from "./energy.js";
import * as runtime from "./runtime.js";

export function check() {
    const before = runtime.getGameState().getCurrentPosition();
    energy.updateEnergy();
    return JSON.stringify(before) !== JSON.stringify(runtime.getGameState().getCurrentPosition());
}
