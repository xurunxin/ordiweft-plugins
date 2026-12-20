package receipts

// DesignLibraryCollection preserves the origin label on legacy library records.
const DesignLibraryCollection = "MiniMax Design"

// RequiresGuideRouting excludes guides that require an explicit channel match
// from the broad domain/model fallback.
func RequiresGuideRouting(id string) bool {
	switch id {
	case "prompt-gpt-image", "prompt-seedance", "prompt-magi", "prompt-voice-design":
		return true
	}
	return false
}

// VisualProfile contains reviewed writing suggestions, never execution grants.
type VisualProfile struct {
	Goals             []string
	Approach, Caution string
}

// VisualProfiles returns a fresh snapshot keyed by exact product skill IDs.
func VisualProfiles() map[string]VisualProfile {
	return map[string]VisualProfile{
		"prompt-qwen-image": {[]string{"typography", "composition"},
			"按版面区域逐段写明中文标题、图表和层级。", "小字、数字和图表关系逐项校对，精确数据可用排版层。"},
		"prompt-gpt-image": {[]string{"local_edit", "typography", "product"},
			"适合把局部改动、原样保留区和指定文案分别写清。", "检查非编辑区、品牌拼写与包装轮廓，不能保证像素不变。"},
		"prompt-gemini-image": {[]string{"identity", "multi_reference", "product"},
			"沿用同一主参考锁定主体外观。多图合成时另指定环境与光线来源。", "逐张核对身份、比例和反射，多主体时留意人物串位。"},
		"prompt-flux": {[]string{"local_edit", "style", "product"},
			"把物体、材质或风格的变化限定在明确区域。", "多项修改容易牵动画幅和细节，先检查原图边界与纹理。"},
		"prompt-seedream": {[]string{"product", "identity", "multi_reference", "typography"},
			"同一产品或角色可共用定稿参考，分别指定各版构图。", "多版要逐张验标识、用字与外观，单张拼版不能代替独立交付。"},
		"prompt-h3-image": {[]string{"composition", "multi_reference", "style"},
			"从用途与版面入手，给不同参考分配内容和风格。", "检查空间关系、留白和文字归属，避免把参考里的杂字带入。"},
		"prompt-kling-image": {[]string{"composition", "typography", "identity", "multi_reference"},
			"按区块写版式与原文，系列画面共享人物设定，逐张说明变化。", "核对文字、跨图连续性和实际返回份数，长图和多张独立原件分别验收。"},
		"prompt-wan-image": {[]string{"multi_reference", "local_edit", "identity"},
			"适合按多个主体的独立外观和局部修改范围组织画面。", "逐版核对主体关系与非编辑区域，组图能力以渠道为准。"},
		"prompt-midjourney": {[]string{"style", "composition"},
			"适合以媒介、配色和光影探索风格与构图。", "风格参考不能锁定产品几何，精确文字和商标宜另行排版。"},
		"prompt-z-image": {[]string{"typography", "style"},
			"用具体场景、用光和简短中英文标牌表达视觉方向。", "不能从文生图推定支持原图编辑，核对字形和位置。"},
		"prompt-ideogram": {[]string{"typography", "composition"},
			"短标题与图形合排时标清原文、位置和阅读顺序。", "长文与多处重复文字应另排并逐字校对。"},
		"prompt-recraft": {[]string{"style", "composition"},
			"以统一色板、线宽与负空间规划成套图形。", "检查各图形的小尺寸辨识度，位图不能当成矢量源文件。"},
		"prompt-grok-image": {[]string{"local_edit", "style"},
			"以简明的场景语言区分原图内容和需要改变的部分。", "核对编辑入口和原图绑定，检查身份及背景漂移。"},
		"prompt-seedance": {[]string{"camera_motion", "keyframes", "multi_reference", "video_edit", "action", "product", "identity"},
			"按节拍分配人物、动作与运镜，产品转动时先明确起止视角。", "逐镜核实身份、标志和运动轴线，动作参考不能代替指定端点。"},
		"prompt-h3": {[]string{"dialogue", "sound_sync", "identity", "multi_reference", "keyframes", "product"},
			"区分人物、空间和产品参考，把动作、对白与配乐按时间对齐。", "核对手与商品的接触，逐句听评口型和音色，另配音乐时避免双声。"},
		"prompt-kling-video": {[]string{"action", "identity", "keyframes", "video_edit"},
			"拆分主体外观、动作轨迹和固定背景，控制表演或转场。", "动作驱动须有匹配模式和真实源视频，留意遮挡、手脚和方向。"},
		"prompt-veo": {[]string{"camera_motion", "dialogue", "sound_sync", "keyframes", "style"},
			"固定用光与美术风格，单镜分开描述机位、主体动作、对白与环境声。", "核对实际可选时长和声音设置，避免把多场戏塞进一个短镜头。"},
		"prompt-magi": {[]string{"multi_shot", "sound_sync", "multi_reference", "keyframes", "product"},
			"按时间段组织多镜头与声音切点，区分产品原图和动作示范。", "检查抓握与产品轮廓、跨镜身份和节拍，精确剪点可留给后期。"},
		"prompt-wan": {[]string{"multi_reference", "camera_motion", "dialogue", "keyframes", "style"},
			"逐项标出主体、运镜、场景或音色来源，跨镜沿用统一风格。", "检查参考编号和人物对应关系，音色参考不能证明逐字同步。"},
		"prompt-happywan": {[]string{"multi_shot", "multi_reference", "keyframes", "camera_motion"},
			"按起止画面和动作节奏规划连续段落或多素材参考。", "长段落易累积偏差，核对时长、续接点和服饰连续性。"},
		"prompt-flux-video": {[]string{"keyframes", "video_edit", "camera_motion"},
			"按可见起止状态描述镜头运动，编辑时注明保留的时序。", "检查关键帧顺序和过渡形变，编辑和新生成要分开。"},
		"prompt-grok-video": {[]string{"action", "video_edit", "keyframes"},
			"围绕一个清晰动作描述动态变化或源视频改动。", "核对参考、改片与首帧模式，勿将参考图误作精确端点。"},
		"prompt-ltx-video": {[]string{"multi_shot", "camera_motion", "dialogue"},
			"按先后次序描述镜头、可见动作和发生时的对白。", "长场景按镜头检查时间与声画衔接，避免同时安排冲突动作。"},
		"prompt-gemini-omni": {[]string{"multi_shot", "video_edit", "keyframes", "multi_reference"},
			"叙事镜头标明切点，编辑已有视频时聚焦指定变化。", "注意意外切镜，逐项检查改片后的构图与原有动作。"},
		"prompt-hailuo": {[]string{"action", "camera_motion", "keyframes"},
			"分开主体运动与镜头路径，写出最后的可见状态。", "核对机位、人物切边和运动空间，专用指令要查当前渠道。"},
		"prompt-pixverse": {[]string{"multi_reference", "action", "keyframes"},
			"明确主体与背景各自的来源，用动作连接起止状态。", "检查遮挡和背景闪变，素材融合与指定端点须分开核实。"},
		"prompt-vidu": {[]string{"identity", "multi_reference", "keyframes"},
			"多角色用位置和动作分别标识，按用途选主体参考或端点。", "检查人物互换、手部接触和前后位置，核对实际参考数量。"},
	}
}
