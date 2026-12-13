import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Play, Plus, Power, Terminal, Trash2, Archive } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ScheduleItem, ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface ServerSchedulesTabProps {
  server: ServerItem;
  token: string;
}

const CRON_PRESETS = [
  { label: 'Every 6 Hours', m: '0', h: '*/6', dom: '*', mon: '*', dow: '*' },
  { label: 'Daily 04:00', m: '0', h: '4', dom: '*', mon: '*', dow: '*' },
  { label: 'Every 30 Min', m: '*/30', h: '*', dom: '*', mon: '*', dow: '*' },
];

export function ServerSchedulesTab({ server, token }: ServerSchedulesTabProps) {
  const { notify } = useToast();
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create schedule form
  const [name, setName] = useState('');
  const [cronMinute, setCronMinute] = useState('0');
  const [cronHour, setCronHour] = useState('*/6');
  const [cronDom, setCronDom] = useState('*');
  const [cronMonth, setCronMonth] = useState('*');
  const [cronDow, setCronDow] = useState('*');
  const [onlyWhenOnline, setOnlyWhenOnline] = useState(true);
  const [creating, setCreating] = useState(false);

  // Per-schedule add task form
  const [addingTaskFor, setAddingTaskFor] = useState<number | null>(null);
  const [taskAction, setTaskAction] = useState<'command' | 'power' | 'backup'>('command');
  const [taskPayload, setTaskPayload] = useState('save-all');
  const [taskOffset, setTaskOffset] = useState(0);

  const loadSchedules = useCallback(async () => {
    try {
      const res = await apiRequest<{ schedules: ScheduleItem[] }>(
        `/api/servers/${server.id}/schedules`,
        { token }
      );
      setSchedules(res.schedules);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load schedules.', 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, token, notify]);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules]);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest(`/api/servers/${server.id}/schedules`, {
        method: 'POST',
        token,
        body: {
          name,
          cron_minute: cronMinute,
          cron_hour: cronHour,
          cron_day_of_month: cronDom,
          cron_month: cronMonth,
          cron_day_of_week: cronDow,
          only_when_online: onlyWhenOnline,
        },
      });
      setName('');
      notify('Cron schedule created.', 'success');
      await loadSchedules();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create schedule.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (sch: ScheduleItem) => {
    try {
      await apiRequest(`/api/servers/${server.id}/schedules/${sch.id}`, {
        method: 'PATCH',
        token,
        body: { is_active: !sch.is_active },
      });
      await loadSchedules();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update schedule.', 'error');
    }
  };

  const handleRunNow = async (sch: ScheduleItem) => {
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/servers/${server.id}/schedules/${sch.id}/run`,
        { method: 'POST', token }
      );
      notify(res.message, 'success');
      await loadSchedules();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to run schedule.', 'error');
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/schedules/${id}`, { method: 'DELETE', token });
      setSchedules((prev) => prev.filter((s) => s.id !== id));
      notify('Schedule deleted.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete schedule.', 'error');
    }
  };

  const handleAddTask = async (e: React.FormEvent, scheduleId: number) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/servers/${server.id}/schedules/${scheduleId}/tasks`, {
        method: 'POST',
        token,
        body: {
          action: taskAction,
          payload: taskAction === 'backup' ? taskPayload || 'Scheduled Backup' : taskPayload,
          time_offset_sec: Number(taskOffset) || 0,
        },
      });
      setAddingTaskFor(null);
      setTaskPayload('save-all');
      setTaskOffset(0);
      notify('Task chained to schedule.', 'success');
      await loadSchedules();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to add task.', 'error');
    }
  };

  const handleDeleteTask = async (scheduleId: number, taskId: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/schedules/${scheduleId}/tasks/${taskId}`, {
        method: 'DELETE',
        token,
      });
      await loadSchedules();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete task.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Create Schedule Form */}
      <form
        onSubmit={handleCreateSchedule}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Create Cron Schedule
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Automate console commands, power cycles, and compressed backups with chained task delays.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CRON_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setCronMinute(p.m);
                  setCronHour(p.h);
                  setCronDom(p.dom);
                  setCronMonth(p.mon);
                  setCronDow(p.dow);
                }}
                className="px-2.5 py-1 rounded bg-[#0B0F19] border border-slate-800 text-[11px] text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <div className="md:col-span-2">
            <label htmlFor="sch-name" className="block text-[11px] text-slate-400 mb-1">
              Schedule Name
            </label>
            <input
              id="sch-name"
              type="text"
              required
              minLength={2}
              placeholder="e.g. Nightly Save & Restart"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <div>
            <label htmlFor="sch-min" className="block text-[11px] text-slate-400 mb-1">
              Minute
            </label>
            <input
              id="sch-min"
              type="text"
              value={cronMinute}
              onChange={(e) => setCronMinute(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label htmlFor="sch-hr" className="block text-[11px] text-slate-400 mb-1">
              Hour
            </label>
            <input
              id="sch-hr"
              type="text"
              value={cronHour}
              onChange={(e) => setCronHour(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label htmlFor="sch-dom" className="block text-[11px] text-slate-400 mb-1">
              Day / Month
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                id="sch-dom"
                type="text"
                aria-label="Day of month"
                value={cronDom}
                onChange={(e) => setCronDom(e.target.value)}
                className="w-full px-2 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white"
              />
              <input
                type="text"
                aria-label="Month"
                value={cronMonth}
                onChange={(e) => setCronMonth(e.target.value)}
                className="w-full px-2 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white"
              />
            </div>
          </div>
          <div>
            <label htmlFor="sch-dow" className="block text-[11px] text-slate-400 mb-1">
              Day of Week
            </label>
            <input
              id="sch-dow"
              type="text"
              value={cronDow}
              onChange={(e) => setCronDow(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyWhenOnline}
              onChange={(e) => setOnlyWhenOnline(e.target.checked)}
              className="rounded border-slate-700 bg-[#0B0F19]"
            />
            Only execute when server is online
          </label>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {creating ? 'Creating...' : 'Create Schedule'}
          </button>
        </div>
      </form>

      {/* Schedule List */}
      {loading ? (
        <div className="h-36 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
      ) : schedules.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-10 text-center">
          <CalendarClock className="w-8 h-8 text-slate-600 mx-auto mb-2.5" aria-hidden="true" />
          <p className="text-sm text-slate-300 font-medium">No schedules configured</p>
        </div>
      ) : (
        <div className="space-y-4">
          {schedules.map((sch) => (
            <div
              key={sch.id}
              className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="font-display text-sm font-semibold text-white">{sch.name}</h3>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#0B0F19] border border-slate-800 text-[#00F0FF]">
                      {sch.cron_minute} {sch.cron_hour} {sch.cron_day_of_month} {sch.cron_month}{' '}
                      {sch.cron_day_of_week}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(sch)}
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border cursor-pointer ${
                        sch.is_active
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {sch.is_active ? 'Active' : 'Paused'}
                    </button>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Last run: {sch.last_run_at ? new Date(sch.last_run_at).toLocaleString() : 'Never'}
                    {sch.only_when_online ? ' · Online servers only' : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRunNow(sch)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingTaskFor(addingTaskFor === sch.id ? null : sch.id);
                      setTaskAction('command');
                      setTaskPayload('save-all');
                      setTaskOffset(5);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-slate-200 text-xs font-medium hover:border-[#00F0FF] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
                    Add Task
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSchedule(sch.id)}
                    aria-label={`Delete schedule ${sch.name}`}
                    className="p-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Chained tasks list */}
              <div className="space-y-2 border-t border-slate-800/80 pt-3">
                {sch.tasks.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No tasks chained yet. Click &quot;Add Task&quot; to send a console command, power
                    signal, or create a backup.
                  </p>
                ) : (
                  sch.tasks.map((t, idx) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-800/80 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-slate-500">#{idx + 1}</span>
                        {t.action === 'command' && <Terminal className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />}
                        {t.action === 'power' && <Power className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                        {t.action === 'backup' && <Archive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        <span className="uppercase text-[10px] font-semibold text-slate-400">
                          {t.action}
                        </span>
                        <code className="font-mono text-slate-200 truncate">{t.payload || '(auto)'}</code>
                        {t.time_offset_sec > 0 && (
                          <span className="font-mono text-[11px] text-amber-300 shrink-0">
                            +{t.time_offset_sec}s delay
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(sch.id, t.id)}
                        aria-label="Remove task"
                        className="text-slate-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {addingTaskFor === sch.id && (
                <form
                  onSubmit={(e) => handleAddTask(e, sch.id)}
                  className="p-3.5 rounded-lg bg-[#0B0F19] border border-[#00F0FF]/35 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Action</label>
                    <select
                      value={taskAction}
                      onChange={(e) => {
                        const next = e.target.value as 'command' | 'power' | 'backup';
                        setTaskAction(next);
                        setTaskPayload(next === 'power' ? 'restart' : next === 'backup' ? 'Scheduled Backup' : 'save-all');
                      }}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#111827] border border-slate-700 text-xs text-white"
                    >
                      <option value="command">Send Command</option>
                      <option value="power">Send Power Action</option>
                      <option value="backup">Create Backup (.tar.gz)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-400 mb-1">Payload</label>
                    {taskAction === 'power' ? (
                      <select
                        value={taskPayload}
                        onChange={(e) => setTaskPayload(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-[#111827] border border-slate-700 text-xs text-white"
                      >
                        <option value="start">Start</option>
                        <option value="restart">Restart</option>
                        <option value="stop">Stop</option>
                        <option value="kill">Kill</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={taskPayload}
                        onChange={(e) => setTaskPayload(e.target.value)}
                        placeholder={taskAction === 'backup' ? 'Backup label' : 'e.g. say Restarting in 10s'}
                        className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-slate-700 text-xs font-mono text-white"
                      />
                    )}
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-[11px] text-slate-400 mb-1">Delay (sec)</label>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        value={taskOffset}
                        onChange={(e) => setTaskOffset(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg bg-[#111827] border border-slate-700 text-xs font-mono text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
