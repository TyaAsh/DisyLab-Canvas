export function VideoRecreationSkillGuide({ compact = false }: { compact?: boolean }) {
  return <div className="recreation-skill-guide">
    <strong>把喜欢的视频，换成你的内容</strong>
    <p>保留原片动作、运镜和节奏，统一替换人物、场景、道具或产品，最后得到一条完整视频。</p>
    <ol>
      <li><b>放入素材</b><span>选原视频，说清“把什么换成什么”，按需添加参考图。</span></li>
      <li><b>确认替换</b><span>核对“原片对象 → 替换内容”。需要修改时展开“调整”，然后生成预览。</span></li>
      <li><b>预览并生成</b><span>满意后生成完整视频。模型默认使用项目设置，手动更换集中在“高级设置”。</span></li>
    </ol>
    {!compact && <p>例如：把 12 秒样片里的主角换成 Disy 猫猫人、场景换成咖啡店，保留动作与时长。生成前会检查模型是否支持原片与参考素材。</p>}
    <small>进度自动保存在当前画布，可在制作台的“记录”里恢复。图像预览与视频生成分别使用对应模型额度。</small>
  </div>
}
