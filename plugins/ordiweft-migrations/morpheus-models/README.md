# Morpheus 模型目录适配器

`ordiweft-migrations/morpheus-models` 1.0.0 是独立的 data 插件。它通过 `model-directory` 内容贡献声明受管服务类型、Agent 查询视图、目录字段映射、文档模型来源和管理员错误提示。它不包含 Morpheus 实现，不提供服务地址、凭据、代理请求或可执行脚本。

## 安装和迁移

1. 在受信主机使用 PowerShell 7 和 RTK，从插件仓库根目录执行以下命令。使用经过摘要校验的宿主 CLI，输出选择全新路径。

```powershell
$root = 'plugins/ordiweft-migrations/morpheus-models/1.0.0/source'
rtk proxy $cli verify -root $root
rtk proxy $cli pack -root $root -out $newZip
```

2. 在隔离 Ordiweft 实例通过插件中心导入、核对并激活 ZIP。记录宿主返回的 release digest。设置 `ORDIWEFT_MODEL_DIRECTORY_RELEASE` 为该摘要，保留原模型服务地址和令牌配置。ZIP 文件 SHA-256 与 release digest 不同。
3. 在候选实例执行目录预检，核对角色、模型、旧会话绑定、目录权限和诊断。模型服务和目录均通过后再切换。不要向真实模型发送测试请求。该开发包尚未注册官方目录、签名或发布。
4. 无显式摘要的存量部署暂时使用原目录字段，管理操作错误显示通用提示。明确指定的摘要缺失、未激活、失效或与服务不匹配时不回退。更换或回退应同时匹配激活版本和部署摘要。

## 验收范围

在具备专用合成测试数据库和内容目录的宿主工作区执行下列命令，不使用生产配置。

```powershell
$env:ORDIWEFT_TEST_MODEL_DIRECTORY_ZIP = $newZip
go test ./pkg/pluginhost ./internal/httpapi -run 'TestModelDirectory|TestManagedModelSelectionAndDisableGateBothConsumers|TestPlanningAdmissionRecoversOnlyConfirmedOriginalSlot' -count=1 -v
```

宿主管理模型目录和 Agent 新会话共用原有受信服务，插件开发所需的目录能力从同一响应核对。旧会话的身份、工具授权、原模型版本和回执仍由宿主校验。现有代码执行和渲染服务无需改动。该包只处理目录适配，不能单独替代 Agent 运行服务、生成插件或文档识别后端。
