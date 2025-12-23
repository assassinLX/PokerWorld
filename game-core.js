// 兼容入口：作为模块聚合导出（不再在此处自动启动游戏）

export * from "./src/core/constants.js";
export { CardDeck } from "./src/domain/CardDeck.js";
export { Snake } from "./src/domain/Snake.js";
export { AudioManager } from "./src/audio/AudioManager.js";
export { PlayActionStrategyRegistry } from "./src/systems/PlayActionStrategyRegistry.js";
export { DerivedStatPipeline } from "./src/systems/DerivedStatPipeline.js";
export { SnakeGame } from "./src/game/SnakeGame.js";
export { GameUI } from "./src/ui/GameUI.js";
