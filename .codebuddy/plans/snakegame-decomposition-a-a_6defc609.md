## Product Overview

对现有贪吃蛇玩法进行“保守拆分重构”：在不改变 `new SnakeGame(canvas, ui)` 入口与 `GameUI` 使用方式的前提下，将 `src/game/SnakeGame.js` 按“渲染→AI→技能”顺序拆分为更清晰的模块，并补齐关键 JSDoc 与中文块注释；游戏画面表现与交互手感保持一致（Canvas 绘制效果不变、特效/提示不变）。

## Core Features

- **独立渲染器**：将网格/蛇身/食物/特效/调试信息等绘制逻辑抽出为可复用渲染模块，确保每帧画面一致。
- **AI 决策引擎**：将路径/评分/避障/策略等决策逻辑抽出为 AI 引擎模块，确保相同行为输入产生相同决策输出。
- **技能子系统（飞机→顺子/炸弹）**：将技能触发、冷却、结算、动画/提示相关逻辑按技能拆分，并由统一技能管理器调度；玩法规则保持不变。
- **文档化与可读性**：为关键函数、核心数据结构、状态机/常量表补充 JSDoc 与中文块注释，便于后续维护与扩展。

## Tech Stack（基于现有项目，前端本地运行）

- 语言/模块：JavaScript（ESM import/export），以类/组合对象为主
- 渲染：HTML5 Canvas（保持原绘制调用与像素表现）
- 文档：JSDoc + 中文块注释（关键函数/数据结构/状态字段）

## System Architecture（保守分层：入口不变、内部委托）

- **Monolithic Entry + Layered Modules**：`SnakeGame` 保持对外 API 不变，仅把职责委托给 Renderer / AI / Skills

```mermaid
graph TD
  A[SnakeGame.js<br/>入口与主循环] --> B[SnakeRenderer<br/>渲染层]
  A --> C[SnakeAIEngine<br/>决策层]
  A --> D[SkillSystem<br/>技能调度]
  D --> D1[PlaneSkill]
  D --> D2[StraightSkill]
  D --> D3[BombSkill]
  A --> E[GameUI<br/>外部依赖保持不变]
```

## Module Division（建议文件划分）

- **src/game/SnakeGame.js**
- 责任：对外入口、主循环/时序、状态聚合、协调调用（Renderer/AI/Skills/UI）
- 依赖：Renderer、AIEngine、SkillSystem、GameUI（保持原注入方式）
- **src/game/render/SnakeRenderer.js**
- 责任：把“状态 → Canvas 画面”纯渲染化；封装绘制顺序与层级
- 暴露：`render(ctx, state, options)` 或 `renderer.render(state)`
- **src/game/ai/SnakeAIEngine.js**
- 责任：从游戏状态生成下一步动作/方向/技能建议（不直接改状态）
- 暴露：`decide(state) => action`
- **src/game/skills/SkillSystem.js**
- 责任：统一注册、触发、冷却、结算；屏蔽具体技能细节
- 暴露：`tryActivate(name, state)`, `update(state, dt)`, `getHudState()`
- **src/game/skills/PlaneSkill.js / StraightSkill.js / BombSkill.js**
- 责任：各自规则与结算（输入 state、输出变更或事件），保持原有判定与效果

## Data Flow（每帧流程：先决策/结算，再渲染）

```mermaid
flowchart LR
  U[输入/AI建议] --> G[SnakeGame<br/>更新循环]
  G --> S[SkillSystem<br/>触发/结算/冷却]
  G --> M[移动/碰撞/得分等核心规则<br/>保持原逻辑]
  G --> R[SnakeRenderer<br/>绘制一帧]
  R --> C[Canvas]
  G --> UI[GameUI<br/>提示/面板更新]
```

## Core Directory Structure（建议）

```
src/
  game/
    SnakeGame.js
    render/
      SnakeRenderer.js
    ai/
      SnakeAIEngine.js
    skills/
      SkillSystem.js
      PlaneSkill.js
      StraightSkill.js
      BombSkill.js
```

## Key Code Structures（示例轮廓）

```js
/**
 * @typedef {Object} GameState
 * @property {number} tick
 * @property {Array<{x:number,y:number}>} snake
 * @property {{x:number,y:number}} food
 * @property {Object} skills
 */

/** 渲染器：只读 state，不产生规则副作用 */
export class SnakeRenderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas, ui) {}
  /** @param {GameState} state */
  render(state) {}
}

/** AI：只基于 state 生成动作建议 */
export class SnakeAIEngine {
  /** @param {GameState} state */
  decide(state) { return { direction: null, skill: null }; }
}

/** 技能系统：注册/触发/更新，内部委托到各技能 */
export class SkillSystem {
  constructor(skills) {}
  tryActivate(name, state) {}
  update(state, dt) {}
}
```

## Technical Implementation Plan（拆分策略：搬家为主、零行为改动优先）

1. **渲染先行**：将所有 canvas draw 相关代码迁移到 Renderer，SnakeGame 仅传入 state 与必要绘制参数；逐帧对比确保一致。
2. **AI 次之**：将 AI 计算与辅助函数迁移到 AIEngine；SnakeGame 只消费 `decide()` 结果；确保相同输入输出一致。
3. **技能最后**：先抽“飞机”技能，再抽“顺子/炸弹”；保持原触发入口、判定顺序、冷却/计时与 UI 提示一致。
4. **注释补齐**：对“状态结构、主循环、技能状态机、AI 评分/搜索、渲染层级”添加 JSDoc + 中文块注释；避免重复/无效注释。

## Integration Points

- `SnakeGame(canvas, ui)` 构造与对外方法保持不变
- `GameUI` 的调用点与传参保持不变（必要时仅由 SnakeGame 继续转发）
- 模块间通信统一使用普通对象（state/action/event），避免引入新全局依赖

## Agent Extensions

- **SubAgent: code-explorer**
- Purpose: 跨文件检索 `SnakeGame.js` 中渲染/AI/技能相关代码段与调用关系，辅助安全搬迁与引用回填
- Expected outcome: 产出可迁移代码清单（函数/常量/状态字段/调用点），并定位需要保持不变的对外 API 与 UI 交互点