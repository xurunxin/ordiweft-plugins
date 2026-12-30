# 订阅渠道实例管理服务

织序通过独立的本机服务管理即梦 CLI 和 MiniMax Design 订阅账号。每个托管实例使用一个受信模板、一个子进程和一份独立任务日志。已有渠道可以外接，仍由原部署方负责进程、日志和令牌。方舟或 MiniMax 官方 API 通过原连接注册，托管订阅实例不会继承它们的密钥。

## 部署边界

- 使用 Node.js 24，连同本仓的 `channels/` 和 `deploy/channel-manager/` 按原相对路径部署。服务只使用 Node 内置库和受审的渠道实现。不要在插件沙箱中启动管理器，不需要放宽 runner 的网络或文件权限。
- 管理器、宿主、渠道须共享回环网络。管理器和每个渠道只监听各自的 `127.0.0.1` 端口。外接实例也必须有独立回环端口。禁止将控制端口暴露给用户、反向代理或插件。
- 使用专用低权限系统账号。配置、受信程序、PATH 和状态目录由部署方保护。Unix 状态目录权限设为 0700，凭据文件为 0600。Windows 使用只允许服务身份和授权维护人员读取的 ACL。控制令牌和各渠道 Bearer 使用独立随机值，每个至少 32 个可见 ASCII 字符，不含空格。不要复用供应商凭据作为渠道令牌。
- 进程间仅传当前模板。子进程不继承宿主令牌、官方 API 密钥、代理或 Node 启动参数。每个账号各用独立的 HOME、USERPROFILE、APPDATA、临时目录、工作目录和日志。它们在同一个系统身份下运行，无法防御恶意本机可执行文件。即梦 CLI 必须先确认登录缓存确实按这些目录隔离。依赖全局凭据库、系统钥匙串或单例服务的环境，应将账号放在独立系统用户或容器，按外接实例接入。
- 每个模板只对应一个账号和空间。托管实例发现同一连接身份已绑定其他托管实例时会进入 `identity_changed`，原绑定即使暂停也不会转移。Design 模板禁止重复的用户和空间组合。停机核对后备份完整私有状态目录、渠道凭据及配置。不得将旧渠道的日志目录复制为新的可写实例，迁移现有连接时使用 `attach`，保留原回执地址和身份。

## 受信模板

配置由部署端在权限受限的本地文件维护。以下路径和编号仅用于说明。示例中的即梦摘要必须替换，且仅能在完成环境隔离验证后设置 `isolatedHomeVerified`。所有端口均须在 1024 至 65535 之间且互不重复。

```json
{
  "stateRoot": "/srv/ordiweft/instance-state",
  "port": 31000,
  "templates": [
    {
      "name": "jimeng-studio",
      "mode": "managed",
      "channel": "jimeng",
      "port": 31001,
      "bearerFile": "/srv/secrets/jimeng-studio.bearer",
      "concurrency": 3,
      "options": {
        "teamId": "0",
        "executable": "/opt/jimeng/jimeng",
        "digest": "REPLACE_WITH_REVIEWED_CLI_SHA256",
        "runtimeDigests": {},
        "isolatedHomeVerified": true
      }
    },
    {
      "name": "design-a",
      "mode": "managed",
      "channel": "minimax",
      "port": 31002,
      "bearerFile": "/srv/secrets/design-a.bearer",
      "options": {
        "userID": "REPLACE_WITH_DESIGN_ACCOUNT_ID",
        "clientVersion": "4.0.24",
        "ratePlan": "plus-annual"
      }
    },
    {
      "name": "existing-jimeng",
      "mode": "external",
      "channel": "jimeng",
      "port": 31003,
      "bearerFile": "/srv/secrets/existing-jimeng.bearer"
    }
  ]
}
```

- 即梦需要[完整 CLI 安装和运行时校验](../channels/ark-jimeng-channel/README.md)。建议将运行时文件摘要也固定到 `runtimeDigests`。设备授权仍经原渠道的受保护登录入口执行。
- Design 可增加 `options.groupID` 指定空间。新账号省略 `options.tokenFile`，创建后通过原渠道的受保护凭据更新入口提交本人令牌。首次接入核对令牌中的账号与模板 `userID`，沿用渠道的到期和只读余额核验，成功后写入私有目录。已有专用凭据可指定绝对路径 `options.tokenFile`，该文件必须存在、可由服务安全替换且仅供这一实例使用。请先确认账号对应关系。[Design 续期和凭据更新](../channels/minimax-channel/README.md)可能访问真实供应商。
- `concurrency` 默认 3，范围 1 到 64。它只初始化新日志，后续通过渠道设置调整。外接模板不接受 `options` 或并发配置。
- `bearerFile` 保存渠道协议令牌，须与宿主连接配置一致。控制服务不会生成或返回渠道令牌。每次变更模板和轮换 Bearer 后均需按下述排空流程维护服务。不要修改已绑定模板的端口、渠道、登录空间或凭据路径来复用旧日志。

## 启动与接入

1. 由服务管理器向管理器和 Go 宿主注入同一个 `ORDIWEFT_GATEWAY_MANAGER_TOKEN`，仅向宿主设置 `ORDIWEFT_GATEWAY_MANAGER_URL=http://127.0.0.1:31000`。不在命令行、工单或管理提案中传入令牌。
2. 在仓库根目录执行 `node deploy/channel-manager/main.mjs /srv/ordiweft/manager.json`。服务启动后输出 `channel_manager_ready`。每份状态目录只允许一个管理器写入。
3. 从宿主管理入口为托管模板执行 `create`，为外接模板执行 `attach`。使用返回的 `origin` 和预置的渠道 Bearer 配置原渠道连接。在对应渠道完成登录、账号及空间核对，执行 `refresh`，再按原流程登记连接并授权模型。实例管理操作不会代替登录、授予模型权限或自动切换付费接口。
4. 托管订阅任务和报价须携带原协议协商头以及 `X-Ordiweft-Subscription-Connection`，与首次识别的连接完全匹配。不接受官方 API 授权头。续查已提交任务沿用原实例、原授权和原任务编号。
5. 更换账号时使用新模板和实例。退役前先移出新任务调度，再排空，核对原任务、费用、可下载结果和需要保留的历史连接。外接的 `detach` 只更新管理登记，原进程和宿主授权仍需各自管理。

## 控制协议与恢复

`POST /v1/instances` 使用 `Authorization: Bearer …` 和 `Content-Type: application/json`，请求体最多 4096 字节。字段只接受下表中对应项。标识格式为 `^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$`。命令、参数、环境变量、路径、目标 URL 和登录凭据均不可由控制请求指定。

| action | 其他字段 | 效果 |
| --- | --- | --- |
| list | 无 | 返回全部实例的安全投影 |
| status | id | 返回已记录状态 |
| getOperation | operationId | 返回原操作结果，不重复执行 |
| create / attach | id、template、operationId | 分别启用托管模板或登记外接目标 |
| refresh | id、operationId | 重查能力与连接身份，可恢复异常退出的托管进程 |
| drain | id、operationId | 关闭托管实例的新任务入口，保留原任务查询 |
| stop / restart | id、operationId | 先排空，再核对渠道槽位、未知任务、进程内请求、准备中和仍在观察的原任务 |
| start | id、operationId | 启动已停实例，或在核对身份后恢复已排空实例 |
| detach | id、operationId | 解除外接登记，保留原编号、模板和身份以便重新接入 |

例如 `{"action":"create","id":"studio-a","template":"design-a","operationId":"op-create-001"}`。成功时返回 `{"ok":true,"operationId":"op-create-001","instance":{"id":"studio-a","template":"design-a","mode":"managed","state":"awaiting_login","origin":"http://127.0.0.1:31002","revision":2,"updatedAt":1800000000000}}`。列表返回 `instances`，只读查询不带写操作编号。时间使用毫秒，修订号随状态写入递增。失败时仅返回 `{"ok":false,"error":"固定错误码"}`。

- `ready` 表示协议可用且连接身份与登记一致，不能证明余额、可用并发、模型授权或会话有效期。实际调度仍须预检。其余状态为 `awaiting_login`、`identity_changed`、`unavailable`、`draining`、`stopped` 和 `detached`。创建成功后也可能需要继续登录或核对不可用原因。
- 每次恢复时只对回环渠道查询能力和设置，不跟随 HTTP 重定向。每轮结束约 30 秒后复查。按持久化意图恢复托管进程，保留排空状态，不重启已停止实例，不操作外接进程。模板不匹配时保持不可用，恢复原受信配置再复核。渠道自身继续通过原日志核对原回执。
- 写操作先保存意图。同编号、同参数返回原结果，参数冲突返回 `operation_conflict`。响应丢失时按原编号查询，再用 `status` 校验当前状态。若出现 `operation_unconfirmed` 或 `operation_not_found`，核对实例、进程、日志和原回执后再决定处理方式，禁止自动重放。确认收到 `instance_busy` 后，等待原任务完成，再用新操作编号尝试停机。未决记录不得当作失败任务重发。
- 维护管理进程前先逐实例完成排空与核对。管理器退出会通知所有托管子进程关闭并保存日志。恢复时使用原状态目录、模板和身份。回滚可让宿主停用控制 API，原外接服务继续由部署方维护。保留托管实例及控制服务直到不再依赖其原任务查询。

## 合成验证

在仓库根目录使用 Node 24 执行 `node --test deploy/channel-manager/*.test.mjs`。Windows 工作站可使用 `rtk proxy node --test deploy/channel-manager/*.test.mjs`。测试使用临时目录、临时端口、合成令牌、未安装的即梦 CLI 和本机外接桩。未验证真实 CLI 凭据隔离、供应商登录、续期、计费或生产部署。
