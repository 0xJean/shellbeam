export const komariHostSyncCopy = {
  en: { syncedAt: 'Service data last refreshed', unknown: 'Unknown' },
  'zh-CN': { syncedAt: '服务数据最后刷新', unknown: '未知' },
} as const

export const monitoringAlertsCopy = {
  en: {
    monitoringService: 'Monitoring service', sample: 'Sample', evidenceUnavailable: 'Historical rule count without event evidence; excluded from current incidents.', archived: 'Archived', archive: 'Archive', lastObservation: 'Last observation: ',
    observation: { abnormal: 'Abnormal', recovered: 'Recovered', unknown: 'Unknown' },
    localOnly: 'Acknowledging or archiving updates ShellBeam records only; remote health and server notifications are unchanged.', alerts: 'Alerts', relatedDiagnostics: '{count} related diagnostics', noEvidence: 'No event evidence · history and audit retained', open: 'open',
  },
  'zh-CN': {
    monitoringService: '监控服务', sample: '采样', evidenceUnavailable: '历史规则统计缺少事件证据，未计入当前异常。', archived: '已归档', archive: '归档', lastObservation: '最近观测：',
    observation: { abnormal: '异常', recovered: '已恢复', unknown: '未知' },
    localOnly: '确认和归档仅更新 ShellBeam 本地记录，不会修改监控服务的异常事实或停止服务端通知。', alerts: '告警', relatedDiagnostics: '{count} 条关联诊断', noEvidence: '缺少事件证据 · 仅保留历史与审计', open: '未关闭',
  },
} as const

export const monitoringModeCopy = {
  'zh-CN': {
    title: '监控方式', ssh: 'SSH 无探针扫描', server: 'ShellBeam Server + 自有探针',
    sshHint: '默认方式。App 运行且保管库已解锁时，通过已有 SSH 连接扫描，不安装常驻探针。',
    serverHint: '可选。连接 ShellBeam Server、关联节点后，仍需单独确认安装已签名的自有探针。',
    next: '保存后到「设置 → 监控与通知 → ShellBeam 监控」连接服务并关联主机，再在主机「运维详情 → 监控探针」确认安装。已有连接和部署继续保留。',
    retained: '切回 SSH 仅改变本机监控方式，不停止远端探针或服务端通知。需要停止时，请单独确认卸载；关联、凭据、历史和审计均保留。',
    confirmServer: '选择 ShellBeam Server 监控？保存后可关联服务并管理自有探针。此选择不会连接新服务或安装探针；安装仍需单独确认。',
    confirmSsh: '切换到 SSH 无探针扫描？已有远端探针和服务端通知不会自动停止。监控关联、凭据、历史和审计保留，卸载需单独操作。',
    chooseFirst: '请先编辑主机，将监控方式选择为「ShellBeam Server + 自有探针」并确认保存。',
    importConfirm: '将此节点添加为使用 ShellBeam Server 的仅监控主机？不会创建 SSH 凭据或安装探针。',
  },
  en: {
    title: 'Monitoring mode', ssh: 'SSH agentless scanning', server: 'ShellBeam Server + owned probe',
    sshHint: 'Default. Scan over the existing SSH connection while the app is running and the Vault is unlocked. No resident probe is installed.',
    serverHint: 'Optional. Connect ShellBeam Server and link a node, then separately confirm installation of a signed, owned probe.',
    next: 'After saving, connect and link the host in Settings → Monitoring & notifications → ShellBeam monitoring. Confirm installation in the host’s Operations details → Monitoring probe. Existing connections and deployments are retained.',
    retained: 'Switching to SSH changes local monitoring only. Remote probes and server notifications keep running until separately managed. Uninstall requires confirmation; bindings, credentials, history and audit are retained.',
    confirmServer: 'Choose ShellBeam Server monitoring? After saving, you can link a service and manage an owned probe. This choice does not connect a new service or install a probe; installation requires separate confirmation.',
    confirmSsh: 'Switch to SSH agentless scanning? Existing remote probes and server notifications will not stop automatically. Bindings, credentials, history and audit are retained. Uninstall is a separate action.',
    chooseFirst: 'First edit this host, choose “ShellBeam Server + owned probe”, confirm and save.',
    importConfirm: 'Add this node as a monitoring-only host using ShellBeam Server? This does not create SSH credentials or install a probe.',
  },
} as const

export const extensionCopy = {
  en: {
    title: 'Load alert extension', read: 'Check extension', upgrade: 'Upgrade to bundled version', uninstall: 'Uninstall and retain backup', restore: 'Restore retained extension',
    missing: 'Not installed', installed: 'Installed', stopped: 'Stopped', running: 'Running', backup: 'Encrypted recovery backup retained',
    scope: 'Only this service’s load-alert extension changes. Monitoring nodes, metrics, credentials and other channels remain. Load evaluation and its notifications pause while it is stopped.',
    upgradeConfirm: 'Stop this extension, encrypt and save its current state, then install the reviewed bundled version. Preserve rules, silence, events and notification markers. Unknown or modified code is not overwritten. Backup covers extension state and saved configuration; manually added files in its directory are not included.',
    uninstallConfirm: 'Stop and remove this load-alert extension from the service. Its load evaluation and notifications will stop. First retain an encrypted recovery backup in this Vault. Node history, credentials and OperationJob audits remain. Keep this Vault to restore the extension later. Manually added files in its directory are not included in this backup.',
    restoreConfirm: 'Restore the reviewed original code and retained state to this same service. Restore its prior enabled state; notifications may resume. New remote code, state or identity changes block restoration rather than being overwritten.',
    retryConfirm: 'Continue this saved extension operation with a new audit job? Read back first. Existing encrypted backups remain and only the explicitly requested operation may proceed.',
    conflict: 'The extension or its state has changed. The backup remains; read back and resolve the difference before continuing. Unknown code is never overwritten.',
    backupRequired: 'No durable recovery backup is available for this operation. No replacement or deletion was authorized.',
    operations: { upgrade: 'Upgrade', uninstall: 'Uninstall', restore: 'Restore' },
    stages: { prepared: 'Awaiting dispatch', 'stop-dispatched': 'Stop requested', 'backed-up': 'Backup retained', 'delete-dispatched': 'Removal requested', 'replace-dispatched': 'Package replacement requested', 'configuration-dispatched': 'Configuration restore requested', 'start-dispatched': 'Enable state restore requested' },
    stage: 'Recovery stage', review: 'This record preserves an extension operation and encrypted recovery data. Read back to inspect the current result; it is not an editable configuration form.',
  },
  'zh-CN': {
    title: '负载告警扩展', read: '检查扩展', upgrade: '升级到内置版本', uninstall: '卸载并保留备份', restore: '恢复保留的扩展',
    missing: '未安装', installed: '已安装', stopped: '已停止', running: '运行中', backup: '已保留加密恢复备份',
    scope: '只操作当前服务的负载告警扩展。监控节点、指标、凭据和其他通知渠道保持原样。扩展停止期间，负载评估及其通知会暂停。',
    upgradeConfirm: '停止扩展，加密保存当前状态，再安装内置的已核验版本。保留规则、静默、事件和通知标记；不会覆盖未知或被修改的代码。备份包含扩展状态与保存的配置，不包含手工放入扩展目录的其他文件。',
    uninstallConfirm: '停止并从服务端移除负载告警扩展，其负载评估和通知将停止。删除前先在当前保管库中保留加密恢复备份。节点历史、凭据和 OperationJob 审计保留。以后恢复扩展需要保留这个保管库。备份不包含手工放入扩展目录的其他文件。',
    restoreConfirm: '在同一服务恢复原来的已核验代码和保留状态，并恢复此前的启用状态，通知可能继续发送。若远端出现新代码、状态或身份变化，会阻止恢复而不覆盖它们。',
    retryConfirm: '以新的审计任务继续这次扩展操作？先读回核验；已有加密备份保留，只继续这次明确请求的操作。',
    conflict: '扩展或其状态已发生变化。备份继续保留，请先读回并处理差异；不会覆盖未知代码。',
    backupRequired: '这次操作没有可用的持久恢复备份，未授权替换或删除。',
    operations: { upgrade: '升级', uninstall: '卸载', restore: '恢复' },
    stages: { prepared: '等待执行', 'stop-dispatched': '已请求停止', 'backed-up': '备份已保留', 'delete-dispatched': '已请求卸载', 'replace-dispatched': '已请求替换代码', 'configuration-dispatched': '已请求恢复配置', 'start-dispatched': '已请求恢复启用状态' },
    stage: '恢复阶段', review: '这条记录保留扩展操作和加密恢复数据。可读回检查当前结果，不作为可编辑的配置表单。',
  },
} as const

export const hostMetadataSyncCopy = {
  en: { title: 'Host profile sync', fields: 'Sync name, group and tags with linked monitoring services. SSH addresses, credentials and jump settings keep their existing storage.', enable: 'Enable profile sync', disable: 'Stop profile sync', dismiss: 'Dismiss and keep history', retry: 'Retry', resolve: 'Save resolution', local: 'My changes', remote: 'Service value', name: 'Name', group: 'Group', tags: 'Tags', synced: 'Synced', pending: 'Syncing', applying: 'Writing and verifying', conflict: 'Resolve conflicts', retryState: 'Waiting to retry', failed: 'Needs attention', disabled: 'Sync stopped', error: 'The operation did not complete. Refresh and retry; existing profiles and credentials are retained.', warning: 'This service has no conditional writes. Concurrent edits use preflight checks and readback verification; detected conflicts are handled here.', identity: 'Service or node identity changed. Review the link before enabling again.', stale: 'This profile changed. Reopen the editor before saving.', syncDetails: 'Sync details and task' },
  'zh-CN': { title: '主机资料同步', fields: '名称、分组和标签在已关联的监控服务之间双向同步；SSH 地址、凭据和跳板配置保持原有存储。', enable: '启用资料同步', disable: '停止资料同步', dismiss: '保留记录并忽略', retry: '重试', resolve: '保存冲突处理', local: '我的修改', remote: '服务上的值', name: '名称', group: '分组', tags: '标签', synced: '已同步', pending: '同步中', applying: '正在写入并验证', conflict: '需要解决冲突', retryState: '等待重试', failed: '需要处理', disabled: '同步已停止', error: '未完成操作。请刷新后重试；原有资料与凭据仍保留。', warning: '此服务不支持版本条件写入；并发编辑采用读前检查与写后核验，检测到的冲突将在这里处理。', identity: '服务或节点身份变化，请核对关联后重新启用。', stale: '资料已经变化，请重新打开编辑页面后保存。', syncDetails: '同步详情与任务' },
} as const

export const hostNotificationRulesCopy = {
  en: { title: 'Host notification rules', rule: 'Offline notification', description: 'The monitoring service can notify after this host stays offline. It continues when this app is closed. Device reminders are configured separately under local notifications.', scope: 'Changes affect this host on the selected service and its existing notification channels. Saving a rule does not verify notification delivery.', load: 'Read current rule', refresh: 'Refresh from service', enable: 'Notify when offline', grace: 'Offline grace period (seconds)', absent: 'No rule configured', save: 'Save and verify', saving: 'Working…', verified: 'Rule verified on service', pending: 'Saved locally; awaiting verification', applying: 'Writing and verifying', failed: 'Needs attention; changes retained', conflict: 'Service rule changed', disabled: 'This intent has stopped', retry: 'Retry saved changes', keep: 'Apply my changes', adopt: 'Use service rule', local: 'My saved changes', remote: 'Current service rule', cancel: 'Cancel pending changes', history: 'Operation and verification', error: 'Could not complete this operation. Unlock the Vault, refresh the rule and retry. Your saved changes remain available.', unsupported: 'This server version does not support verified rule editing.', limits: 'The service has no conditional writes. Detected concurrent edits require review; an already sent request cannot be recalled.', host: 'Host', choose: 'Choose a monitored host', channels: 'Service delivery depends on its existing channel configuration. This editor does not send a test notification or change device reminders.', invalid: 'Enter an integer from 1 to 86400 seconds.', locked: 'Unlock the Vault to manage notification rules.', on: 'Enabled', off: 'Disabled', awaiting: 'Awaiting a fresh service observation', permission: 'The service rejected access. Check the saved access credential before retrying.', unavailable: 'The service could not be reached or the write result is uncertain. Refresh before retrying.', invalidResponse: 'The service returned unsupported rule data. No further write was sent.', mismatch: 'Readback did not match the saved changes. Review the service rule before retrying.', changedScope: 'The host, service or binding changed. This saved intent will not be sent.', dismissed: 'Pending changes were cancelled; the service rule was not changed by cancellation.' },
  'zh-CN': { title: '主机通知规则', rule: '离线通知', description: '主机持续离线后由监控服务通知，关闭 App 后仍可运行。设备提醒在「本机通知」中单独配置。', scope: '修改影响所选服务中的这台主机及其现有通知渠道。保存规则不代表通知已送达。', load: '读取当前规则', refresh: '从服务刷新', enable: '主机离线时通知', grace: '离线宽限期（秒）', absent: '尚未配置规则', save: '保存并验证', saving: '处理中…', verified: '服务端规则已核验', pending: '已保存到本机，等待核验', applying: '正在写入并核验', failed: '需要处理，修改已保留', conflict: '服务端规则已变化', disabled: '此修改已停止', retry: '重试已保存的修改', keep: '应用我的修改', adopt: '采用服务端规则', local: '我已保存的修改', remote: '服务端当前规则', cancel: '取消待处理修改', history: '操作与核验记录', error: '操作未完成。请解锁保管库、刷新规则后重试；已保存的修改仍可恢复。', unsupported: '此服务版本尚不支持已验证的规则编辑。', limits: '此服务不支持条件写入。检测到并发修改时需处理冲突；已发出的请求无法保证撤回。', host: '主机', choose: '选择已监控主机', channels: '实际投递依赖服务上已有的渠道配置；这里不会发送测试通知或更改设备提醒。', invalid: '请输入 1 至 86400 之间的整数秒数。', locked: '解锁保管库后可管理通知规则。', on: '已启用', off: '已停用', awaiting: '等待新的服务端观测', permission: '服务拒绝访问。请检查已保存的访问凭据后重试。', unavailable: '服务暂时无法访问，或写入结果尚不确定。请先刷新再重试。', invalidResponse: '服务返回的规则数据尚不支持，未继续写入。', mismatch: '回读结果与已保存的修改不一致。请核对服务端规则后重试。', changedScope: '主机、服务或关联已变化，此修改不会继续发送。', dismissed: '待处理修改已取消；取消操作本身未改变服务端规则。' },
} as const

export const policyCopy = {
  en: {
    events: 'Recent server load events', accepted: 'Accepted by service · recipient receipt unavailable', deliveryUnknown: 'Dispatch outcome unknown · will not replay', channelDisabled: 'Service notifications disabled', policyChanged: 'Cancelled after configuration changed', recovered: 'Recovered', missing: 'Enable the bundled extension first, then read the configuration.', mismatch: 'The installed extension differs from this App’s bundled version. It has been preserved; installation and editing are blocked.',
    title: 'Server load rules & silence', setup: 'Enable server load alerts', setupConfirm: 'Install and enable the bundled server extension? It can read monitoring samples and send load notifications while ShellBeam is closed. It uses administrator RPC permission and authenticated routes; it does not change existing channels or offline rules.', scope: 'Runs on the monitoring service, including while ShellBeam is closed. Silence affects only load notifications from this extension; offline, expiry and other service notifications keep their existing settings.',
    channelTitle: 'Notification channel', channelHint: 'Edit the fields declared by an installed channel. Text values are hidden until revealed. Unknown fields are preserved; no remote HTML is executed.', unsupported: 'This field format is preserved but cannot be edited here.', scriptHint: 'Saving channel configuration may change server-side script execution and delivery. Review the destination and script before confirming.',
    rules: 'Load rules', silences: 'Silence schedules', name: 'Name', host: 'Monitored host', metric: 'Metric', threshold: 'Alert at or above', recovery: 'Recover at or below', duration: 'Alert sustain (seconds)', recoveryDuration: 'Recovery sustain (seconds)', enabled: 'Enabled', addRule: 'Add load rule', addSilence: 'Add silence', remove: 'Remove', cpu: 'CPU (%)', memory: 'Memory (%)', disk: 'Disk (%)', load1: 'Load average (1 minute)',
    kind: 'Schedule', once: 'One-time window', weekly: 'Weekly (UTC)', start: 'Starts (local time)', end: 'Ends (local time)', startTime: 'Start time (UTC)', endTime: 'End time (UTC)', days: 'Starting weekdays (UTC)', weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], applies: 'Applies to rules', all: 'All extension load rules', selectRules: 'Selected rules', overnight: 'Weekly windows may cross midnight. The selected weekday is the starting day; times use UTC.', noHosts: 'Read the configuration to discover monitored hosts. A monitored host is required to create a rule.', status: 'Server observations', readOnly: 'Saved change for review; read the configuration to edit current values.', unknown: 'Unknown', firing: 'Alerting', silenced: 'Alerting · notifications silenced', healthy: 'Healthy', pending: 'Waiting for sustained samples', disabled: 'Disabled',
  },
  'zh-CN': {
    events: '最近的服务端负载事件', accepted: '服务端已受理 · 无接收方回执', deliveryUnknown: '发送结果未知 · 不会自动重发', channelDisabled: '服务端通知已关闭', policyChanged: '配置变更后已取消发送', recovered: '已恢复', missing: '请先启用内置扩展，再读取配置。', mismatch: '已安装扩展与此 App 内置版本不同，现有扩展已保留，安装和编辑已阻止。',
    title: '服务端负载规则与静默', setup: '启用服务端负载告警', setupConfirm: '安装并启用 App 内置的服务端扩展？扩展使用管理员 RPC 权限和需要认证的接口读取监控样本、发送负载通知，ShellBeam 关闭后仍运行。现有通知渠道和离线规则保持原样。', scope: '规则在监控服务端执行，ShellBeam 关闭后仍生效。静默仅影响本扩展产生的负载通知；离线、到期及其他服务通知保持原有设置。',
    channelTitle: '通知渠道', channelHint: '编辑已安装渠道声明的配置字段。文本默认隐藏，点击显示后可编辑；未识别字段保留，远端 HTML 不会执行。', unsupported: '此字段格式会保留，目前不能在这里编辑。', scriptHint: '保存渠道配置可能改变服务端脚本执行和投递行为，请先核对接收地址与脚本。',
    rules: '负载规则', silences: '静默计划', name: '名称', host: '监控主机', metric: '指标', threshold: '告警阈值（大于等于）', recovery: '恢复阈值（小于等于）', duration: '持续超限秒数', recoveryDuration: '持续恢复秒数', enabled: '启用', addRule: '添加负载规则', addSilence: '添加静默', remove: '移除', cpu: 'CPU（%）', memory: '内存（%）', disk: '磁盘（%）', load1: '系统负载（1 分钟）',
    kind: '计划类型', once: '单次时间段', weekly: '每周重复（UTC）', start: '开始时间（本地时区）', end: '结束时间（本地时区）', startTime: '开始时刻（UTC）', endTime: '结束时刻（UTC）', days: '开始日期（UTC 星期）', weekdays: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'], applies: '适用规则', all: '全部扩展负载规则', selectRules: '指定规则', overnight: '每周时间段可跨午夜，选择的星期是开始日；时刻统一使用 UTC。', noHosts: '读取配置以获取监控主机，创建规则前需至少有一台监控主机。', status: '服务端观测', readOnly: '当前是已保存修改的只读预览，请读取配置后再编辑。', unknown: '未知', firing: '告警中', silenced: '告警中 · 通知已静默', healthy: '正常', pending: '等待持续样本', disabled: '未启用',
  },
} as const

export const komariMappingCopy = {
  en: {
    importHost: 'Add monitoring-only host', importFailed: 'Could not add host. It may already be linked, or the service changed. Refresh discovery; existing data is retained.',
    title: 'Monitored hosts', description: 'Link a discovered server to an existing host, or add it without SSH. Name and address matches are suggestions that require confirmation.',
    refresh: 'Discover nodes', loading: 'Loading mappings…', empty: 'No enabled monitoring services in this Vault.',
    loadFailed: 'Node discovery failed. Check the server, token and Vault; saved choices remain available.',
    credentialMissing: 'No server API key is saved for this service in this Vault. In Settings → Monitoring & notifications, select the saved service, enter its API key and save.',
    credentialReadFailed: 'The server API key could not be read from this Vault. Unlock the Vault and try again.',
    permissionDenied: 'The monitoring service rejected API access. Check the saved server API key and its permissions.',
    endpointUnavailable: 'The monitoring service could not be reached from this app. Check the server address, SSH forwarding and network access.',
    requestTimedOut: 'Monitoring node discovery timed out. Check the connection and try again.',
    requestFailed: 'The monitoring service did not return a usable node list. Check the server version and try again.',
    noNodes: 'Node discovery completed: the server returned no nodes.',
    saveFailed: 'The mapping could not be saved. Refresh and try again.', conflict: 'Mappings changed in another session. Discover nodes again before saving.',
    locked: 'Unlock this Vault to discover nodes or change mappings.', node: 'Node', host: 'Host', automatic: 'Automatic address matching',
    manual: 'Manual binding', matched: 'Suggested match · confirm before linking', unmapped: 'Unmapped', ambiguous: 'Address matches multiple hosts; choose one explicitly.',
    missing: 'Node absent from the latest discovery; manual binding is retained.', unavailable: 'Saved node; current discovery is unavailable.',
    apply: 'Save binding', reset: 'Unlink', saving: 'Saving…', choose: 'Choose a host', noHosts: 'No hosts in this Vault.',
    hostMissing: 'Saved host is unavailable', occupied: 'already manually bound',
  },
  'zh-CN': {
    importHost: '添加为仅监控主机', importFailed: '添加失败，节点可能已关联或服务配置已变化。请刷新发现结果，现有数据保持不变。',
    title: '监控主机', description: '关联当前目录的主机，或添加为仅监控主机。名称和地址匹配仅供建议，确认后才会关联。',
    refresh: '发现节点', loading: '正在加载映射…', empty: '当前 Vault 没有已启用的监控服务。',
    loadFailed: '节点发现失败，请检查服务器、Token 和 Vault；已保存的绑定仍然保留。',
    credentialMissing: '当前 Vault 尚未为此服务保存服务器 API 密钥。请在设置 → 监控与通知中选择已保存的服务，填写 API 密钥并保存。',
    credentialReadFailed: '无法从当前 Vault 读取服务器 API 密钥，请解锁保管库后重试。',
    permissionDenied: '监控服务拒绝了 API 访问，请检查已保存的服务器 API 密钥及其权限。',
    endpointUnavailable: 'App 无法连接监控服务，请检查服务器地址、SSH 转发和网络访问。',
    requestTimedOut: '监控节点发现超时，请检查连接后重试。',
    requestFailed: '监控服务未返回可用的节点列表，请检查服务器版本后重试。',
    noNodes: '节点发现已完成：服务器返回 0 个节点。',
    saveFailed: '映射保存失败，请刷新后重试。', conflict: '其他会话已修改映射，请重新发现节点后再保存。',
    locked: '请解锁当前 Vault 后发现节点或修改映射。', node: '节点', host: '主机', automatic: '按地址自动匹配',
    manual: '手动绑定', matched: '建议关联 · 待确认', unmapped: '未映射', ambiguous: '地址匹配到多台主机，请明确选择一台。',
    missing: '最近发现结果中没有此节点，手动绑定仍保留。', unavailable: '已保存的节点，当前无法完成发现。',
    apply: '保存绑定', reset: '解除关联', saving: '正在保存…', choose: '选择主机', noHosts: '当前 Vault 没有主机。',
    hostMissing: '已绑定的主机不可用', occupied: '已被手动绑定',
  },
} as const

export const fleetDashboardCopy = {
  en: {
    title: 'Dashboard', summary: '{total} hosts · {online} online', refreshed: 'refreshed {time}', sources: 'metrics from probes, the monitoring service and SSH scans',
    tabResources: 'Resources', tabOps: 'Alerts & network', tabAssets: 'Assets & compliance', range: 'Time range', refresh: 'Refresh',
    rangeLabel: { 1: 'Last hour', 24: 'Last 24 hours', 168: 'Last 7 days' } as Record<number, string>,
    kpiOnline: 'Online hosts', kpiOnlineSub: '{offline} offline · {stale} stale', kpiAlerts: 'Active alerts', kpiAlertsSub: 'vs yesterday', kpiCpu: 'Average CPU', kpiCpuSub: 'Peak {value}% · {host}', kpiNet: 'Network throughput',
    noData: 'No samples in this range yet', noSamples: 'No samples',
    clusterCpu: 'Cluster CPU · {range}', clusterCpuSub: 'Top {count} hosts by CPU · dashed line is the 85% alert line',
    status: 'Host status', statusSub: '{count} hosts · live', online: 'Online', attention: 'Alerting', offline: 'Offline', checking: 'Checking',
    viaServer: 'Monitoring · Server', viaSsh: 'SSH scan without probe', unit: 'hosts',
    heatmap: 'Resource heatmap · {metric}', heatmapSub: 'Each cell {bucket} · darker is busier · red ≥ 85%', low: 'Low', high: 'High',
    diskTop: 'Disk usage top 5', diskTopSub: 'Sorted by usage',
    alertTrend: 'Alert trend · last {days} days', alertTrendSub: 'Stacked by severity · {count} total', info: 'Info', warning: 'Warning', critical: 'Critical', days7: '7 days', days30: '30 days', today: 'Today',
    alertSources: 'Alert sources', alertSourcesSub: 'Opened in the last 7 days', monitoring: 'Monitoring service', localRules: 'Local alert rules', thisWeek: 'this week',
    ackTime: 'Mean time to acknowledge', recoverTime: 'Mean time to recover', minutes: '{value} min', minuteUnit: 'min', metricMemory: 'Memory', metricDisk: 'Disk',
    network: 'Network throughput · all hosts', networkSub: 'Inbound / outbound', inbound: 'In', outbound: 'Out', peak: 'Peak',
    latency: 'SSH latency', latencySub: 'Latest connection · ms', viaJump: 'via jump host {name}',
    capacity: 'Capacity map', capacitySub: 'X: CPU · Y: memory · bubble size: disk · red zone is tight', memory: 'Memory %',
    probes: 'Probes and monitoring mode', probesSub: '{count} hosts', serverMode: 'Server mode', probeVersion: 'ShellBeam probe {version}', sshOnly: 'SSH scan without probe', unknownVersion: 'unknown version',
    certs: 'Certificate expiry', certsSub: 'From Sites & SSL scans · days left', certsEmpty: 'Run a Sites & SSL scan in a host workspace to list certificates here.', days: '{value} d',
    os: 'Operating systems', osSub: 'By distribution', region: 'Regions', regionSub: 'By IP location', others: '{count} more',
    openCharts: 'Open monitoring charts',
  },
  'zh-CN': {
    title: '仪表盘', summary: '{total} 台主机 · {online} 台在线', refreshed: '数据刷新于 {time}', sources: '指标来自监控探针、监控服务与 SSH 扫描',
    tabResources: '资源', tabOps: '告警与网络', tabAssets: '资产与合规', range: '时间范围', refresh: '刷新',
    rangeLabel: { 1: '最近 1 小时', 24: '最近 24 小时', 168: '最近 7 天' } as Record<number, string>,
    kpiOnline: '在线主机', kpiOnlineSub: '{offline} 台离线 · {stale} 台数据陈旧', kpiAlerts: '活跃告警', kpiAlertsSub: '较昨日', kpiCpu: '平均 CPU', kpiCpuSub: '峰值 {value}% · {host}', kpiNet: '网络吞吐',
    noData: '这个时间范围内还没有采样', noSamples: '暂无采样',
    clusterCpu: '集群 CPU · {range}', clusterCpuSub: 'CPU 最高的 {count} 台主机 · 虚线为 85% 告警线',
    status: '主机状态', statusSub: '{count} 台 · 实时', online: '在线', attention: '告警', offline: '离线', checking: '检测中',
    viaServer: '监控来源 · Server', viaSsh: 'SSH 无探针扫描', unit: '台',
    heatmap: '资源热力图 · {metric}', heatmapSub: '每格 {bucket} · 颜色越深占用越高 · 红色 ≥ 85%', low: '低', high: '高',
    diskTop: '磁盘占用 Top 5', diskTopSub: '按使用率排序',
    alertTrend: '告警趋势 · 最近 {days} 天', alertTrendSub: '按严重级别堆叠 · 共 {count} 条', info: '提示', warning: '警告', critical: '严重', days7: '7 天', days30: '30 天', today: '今天',
    alertSources: '告警来源', alertSourcesSub: '最近 7 天产生', monitoring: '监控服务', localRules: '本地告警规则', thisWeek: '本周',
    ackTime: '平均确认用时', recoverTime: '平均恢复用时', minutes: '{value} 分钟', minuteUnit: '分钟', metricMemory: '内存', metricDisk: '磁盘',
    network: '网络吞吐 · 全部主机', networkSub: '入站 / 出站', inbound: '入站', outbound: '出站', peak: '峰值',
    latency: 'SSH 延迟', latencySub: '最近一次连接 · ms', viaJump: '经跳板 {name}',
    capacity: '容量分布', capacitySub: '横轴 CPU · 纵轴内存 · 圆点大小为磁盘占用 · 红区为紧张', memory: '内存 %',
    probes: '探针与监控方式', probesSub: '{count} 台主机', serverMode: 'Server 模式', probeVersion: 'ShellBeam 监控探针 {version}', sshOnly: 'SSH 无探针扫描', unknownVersion: '版本未知',
    certs: '证书到期', certsSub: '来自站点与 SSL 扫描 · 剩余天数', certsEmpty: '在主机工作台的「站点与 SSL」扫描一次后，证书会列在这里。', days: '{value} 天',
    os: '操作系统', osSub: '按发行版', region: '地区分布', regionSub: '按 IP 地理位置', others: '其他 {count} 地',
    openCharts: '打开监控图表',
  },
} as const
