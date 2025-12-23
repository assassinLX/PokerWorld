import { SnakeGame } from "./src/game/SnakeGame.js";
import { GameUI } from "./src/ui/GameUI.js";

window.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("gameCanvas");
  const ui = new GameUI();
  new SnakeGame(canvas, ui);
});
