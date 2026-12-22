# KID-11次-提交说明

本次提交围绕上一轮问题核查结果，修复后端事务与读锁占用、影片简介无法更新、已下映影片仍可排片、列表与订单查询性能隐患，同时刷新自动化测试证据并同步背景图资源路径。

## 一、后端事务与查询优化

- `src/backend/server.cjs`：
  - 移除每个请求固定执行两次 `tx()` 的写法；新增 `sweep(t)`，仅当确实存在超时待支付订单或超时锁定座位时才开启一次清理写事务；
  - 将 `list`、`map`、`orders`、`schedules`、`stats`、`allorders` 归为只读操作，不再进入 `BEGIN IMMEDIATE` 写事务；写操作仍保持单次事务包裹；
  - 15 秒后台定时清理改为调用 `sweep(clock())`，无超时数据时不占写锁；
  - `list` 接口的类型、日期、影厅、影院、在映状态与票价条件全部下沉到 SQL 筛选，不再全量查询后用 JavaScript 逐条过滤；
  - `orderView` 由逐订单查询明细与退款改为订单、订单明细、退款三次批量查询后在内存中按订单分组，保持返回字段结构不变。

## 二、影片维护与排片规则

- `src/backend/server.cjs`：
  - `movieSave` 更新分支补充 `intro=COALESCE(?,intro)`：传入简介时更新，不传时保留原值，并限制简介最长 500 字；
  - `create` 新增校验：已下映影片不可新增或改排场次，返回 409「影片已下映，不可排片」；
- `src/frontend/ui.js` 与 `src/frontend/assets/css/app.css`：
  - 后台新增 / 编辑影片表单增加「影片简介」文本域，选择影片时自动回填，保存后影片详情弹窗同步显示新简介；
  - 新增文本域样式，与现有输入框视觉保持一致。

## 三、前端渲染优化

- `src/frontend/ui.js`：
  - 新增 `setHTML(el, html)` 缓存各容器上次渲染的 HTML，内容未变化时不再重建 DOM；
  - 导航、筛选 chips、影片卡片、分页、选座区、订单区、排片表格、影片详情弹窗与管理后台均改用 `setHTML` 更新；
  - `renderAdmin` 在管理后台 HTML 未变化时跳过重复的预览同步与事件绑定；表单提交统一改为 document 级事件委托，避免重复绑定；
  - 后台表单选择影片 / 场次时改为从 `state.all` 读取最新数据，避免跳过重渲染后事件处理器持有旧闭包数据。

## 四、背景图资源路径

- 页面背景底图由 `src/frontend/assets/zzz-bg.png` 移动至 `src/frontend/assets/bg/zzz-bg.png`；
- `src/frontend/assets/css/base.css` 中 `.bg-layer` 的引用同步改为 `url("../bg/zzz-bg.png")`；
- `README.md` 的视觉资源说明与目录结构同步更新；`preview/` 保持不变。

## 五、测试与文档

- `tests/tests.cjs` 新增 3 项回归用例：
  - 影片简介可编辑，且再次保存未传简介时保留原值；
  - 已下映影片禁止新增排片；
  - 外部写事务期间只读 `/api/list` 仍可正常返回（验证只读请求不占用写锁）；
- `tests/browser.cjs` 适配新版界面：使用 `data-nav` 顶部导航、筛选 chips 与后台排片日期 / 时间下拉，覆盖顾客注册、四条件检索、选座、支付、退票、余票 60→58→60 与店长查看 20 场排片、21:30 冲突排片被拒流程；
- 已实际重新运行后端与 Chrome 端到端测试，刷新 `tests/tests.log`（**37 / 37 passed**）与 `tests/browser.log`（全部 PASS）；
- `README.md`、`docs/验证版说明.md`、`docs/TASKS.md` 同步测试数量、测试分组说明与端到端验收状态。

## 六、说明

- 座位图实时同步（P1-4）按既定意见暂不修改，界面文案与现有刷新行为保持原样；
- 除 `sweep` 清理超时数据外，未改动锁座与退票业务规则，原有并发占座、幂等支付 / 退款逻辑保持不变。
