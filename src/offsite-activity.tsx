import type { OffsiteActivity, OffsiteEngagement } from '../shared/offsite-activity';
import { timestamp } from './offsite-api';

export function Validity({ activity }: { activity: OffsiteActivity }) {
  const label = activity.status === 'expired' ? '已过期' : activity.status === 'scheduled' ? '截止日未过' : '有效期未知';
  return <div className="offsite-validity">
    <span className={`offsite-platform offsite-validity-${activity.status}`}>{label}</span>
    {activity.deadline && <small>截止 {activity.deadline}</small>}
  </div>;
}

export function PostHeat({ activity, samples, detailed = false }: {
  activity: OffsiteActivity; samples: OffsiteEngagement[]; detailed?: boolean;
}) {
  const shown = detailed ? samples : samples.slice(0,1);
  return <div className="offsite-heat">
    {activity.featured && <span className="offsite-platform">{activity.featured === 'Frontpage' ? '首页推荐' : '热门'}</span>}
    {shown.map(sample => {
      const metrics = [sample.views != null && `浏览 ${sample.views}`, sample.votes != null && `投票分数 ${sample.votes}`,
        sample.comments != null && `评论 ${sample.comments}`].filter(Boolean);
      return <div key={sample.at}>
        <span>{metrics.join(' · ')}</span>
        <small>{sample.at.length === 10 ? '公开页面快照核对于' : '采集于'} {timestamp(sample.at)}</small>
      </div>;
    })}
    {shown.length === 0 && <small>互动数据暂无</small>}
  </div>;
}
