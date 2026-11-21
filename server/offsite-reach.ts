// Both views show the same per-post observations, newest first.
export const recentReach = `(SELECT json_group_array(json_object('views',views,'votes',votes,'comments',comments,'at',at))
  FROM (SELECT views,votes,comments,at FROM offsite_reach WHERE entryId=a.id ORDER BY at DESC LIMIT 2))`;
