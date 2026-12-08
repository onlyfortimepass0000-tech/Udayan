-- 12: indexes on foreign keys that the app filters by (keeps screens fast as attendance and coin history grow).
create index if not exists enrollments_class_idx          on udayan.enrollments (class_id);
create index if not exists attendance_class_day_idx       on udayan.attendance (class_id, day);
create index if not exists attendance_excused_class_idx   on udayan.attendance_excused (class_id);
create index if not exists attendance_rejects_class_idx   on udayan.attendance_rejects (class_id);
create index if not exists feedback_class_idx             on udayan.feedback (class_id);
create index if not exists session_overrides_class_idx    on udayan.session_overrides (class_id);
create index if not exists sessions_student_idx           on udayan.sessions (student_id);
create index if not exists task_claims_student_idx        on udayan.task_claims (student_id);
create index if not exists task_opens_student_idx         on udayan.task_opens (student_id);
create index if not exists redemptions_student_idx        on udayan.redemptions (student_id);
create index if not exists redemptions_reward_idx         on udayan.redemptions (reward_id);
create index if not exists artists_show_idx               on udayan.artists (show_id);
create index if not exists lead_entries_show_idx          on udayan.lead_entries (show_id);
create index if not exists lead_entries_artist_idx        on udayan.lead_entries (artist_id);
create index if not exists leads_first_artist_idx         on udayan.leads (first_artist_id);
