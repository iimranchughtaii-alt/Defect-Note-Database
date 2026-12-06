import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ChangeRequestSpec,
  DefectNote,
  PartSpec,
  ProductModel,
} from '../types/qc';

interface RequestNotificationsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  isSectionUser: boolean;
  requests: ChangeRequestSpec[];
  notes: DefectNote[];
  models: ProductModel[];
  parts: PartSpec[];
  acknowledgedKeys: string[];
  onMarkAllRead: () => void;
  onOpenDefectLog: () => void;
  onApproveRequest: (requestId: string) => Promise<void>;
  onRejectRequest: (requestId: string) => Promise<void>;
}

function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const RequestNotificationsPanel: React.FC<RequestNotificationsPanelProps> = ({
  isOpen,
  onClose,
  isSectionUser,
  requests,
  notes,
  models,
  parts,
  acknowledgedKeys,
  onMarkAllRead,
  onOpenDefectLog,
  onApproveRequest,
  onRejectRequest,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const noteMap = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const modelMap = useMemo(() => new Map(models.map((m) => [m.id, m.name])), [models]);
  const partMap = useMemo(() => new Map(parts.map((p) => [p.id, p.name])), [parts]);
  const ackSet = useMemo(() => new Set(acknowledgedKeys), [acknowledgedKeys]);

  const sortedRequests = useMemo(
    () =>
      [...requests].sort((a, b) =>
        (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
      ),
    [requests]
  );

  const pendingRequests = useMemo(
    () => sortedRequests.filter((r) => r.status === 'pending'),
    [sortedRequests]
  );

  const resolvedRequests = useMemo(
    () => sortedRequests.filter((r) => r.status !== 'pending').slice(0, 10),
    [sortedRequests]
  );

  if (!isOpen) return null;

  const handleEnableBrowserAlerts = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setBrowserPerm(result);
    } catch {
      // Ignore permission prompt errors
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-end bg-slate-900/35 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="req-notifs-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border border-slate-200 bg-white shadow-xl sm:mt-12 sm:h-auto sm:max-h-[82vh] sm:rounded-lg">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 shrink-0 text-[#0b1f3b]" />
              <h2
                id="req-notifs-title"
                className="font-display text-sm font-bold text-slate-950 sm:text-base"
              >
                User Request Notifications
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {isSectionUser
                ? 'Live approval status for your Edit & Delete requests'
                : 'Real-time floor user Edit & Delete approval queue'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-600 tabular-nums">
            <span className="font-semibold text-slate-900">
              {pendingRequests.length} Pending
            </span>
            <span aria-hidden="true">·</span>
            <span>{resolvedRequests.length} Recent</span>
          </div>

          <div className="flex items-center gap-2">
            {browserPerm === 'default' && (
              <button
                type="button"
                onClick={() => void handleEnableBrowserAlerts()}
                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap cursor-pointer"
              >
                <Bell className="h-3 w-3" />
                <span>Enable Desktop Alerts</span>
              </button>
            )}
            {browserPerm === 'granted' && (
              <span className="text-[11px] font-medium text-emerald-700">
                Desktop Alerts Active
              </span>
            )}
            {browserPerm === 'denied' && (
              <span className="text-[11px] text-slate-400">
                Alerts Blocked
              </span>
            )}

            {isSectionUser && resolvedRequests.length > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <Check className="h-3 w-3" />
                <span>Mark Read</span>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {sortedRequests.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Bell className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2.5 text-sm font-semibold text-slate-800">
                No user request notifications
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {isSectionUser
                  ? 'When you submit an Edit or Delete request, supervisor updates will appear here immediately.'
                  : 'Incoming Edit or Delete requests from floor section users will appear here in real time.'}
              </p>
            </div>
          ) : (
            <>
              {/* Pending Requests */}
              {pendingRequests.map((req) => {
                const note = noteMap.get(req.noteId);
                const serial =
                  note?.defectCode || req.proposedNote?.defectCode || '—';
                const modelName = note
                  ? modelMap.get(note.modelId) || note.modelId
                  : req.proposedNote
                    ? modelMap.get(req.proposedNote.modelId) || req.proposedNote.modelId
                    : 'Record';
                const partName = note
                  ? partMap.get(note.partId) || note.partId
                  : req.proposedNote
                    ? partMap.get(req.proposedNote.partId) || req.proposedNote.partId
                    : '';
                const isBusy = busyId === req.id;

                return (
                  <div key={req.id} className="bg-amber-50/35 px-5 py-3.5 text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={`font-semibold ${
                              req.requestType === 'delete' ? 'text-red-700' : 'text-blue-700'
                            }`}
                          >
                            {req.requestType === 'delete' ? 'Delete Request' : 'Edit Request'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="font-mono font-semibold text-[#0b1f3b] tabular-nums">
                            #{serial}
                          </span>
                          {req.sectionName && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="font-medium text-slate-700">{req.sectionName}</span>
                            </>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          Requested by{' '}
                          <span className="font-semibold text-slate-900">
                            {req.requestedByInspector}
                          </span>{' '}
                          <span className="font-mono text-slate-500">
                            (@{req.requestedByUsername})
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatTimestamp(req.createdAt)}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-700">
                      <span className="font-medium text-slate-900">{modelName}</span>
                      {partName ? ` · ${partName}` : ''}
                      {note ? ` · Qty ${note.affectedQty}` : ''}
                    </div>

                    {req.reason && (
                      <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-900">Reason:</span> {req.reason}
                      </div>
                    )}

                    {!isSectionUser ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenDefectLog();
                          }}
                          className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          Inspect in Defect Log →
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(req.id);
                              try {
                                await onRejectRequest(req.id);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(req.id);
                              try {
                                await onApproveRequest(req.id);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>Awaiting Main Office Admin approval</span>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Resolved Requests */}
              {resolvedRequests.map((req) => {
                const note = noteMap.get(req.noteId);
                const serial =
                  note?.defectCode || req.proposedNote?.defectCode || '—';
                const isUnreadForUser =
                  isSectionUser && !ackSet.has(`${req.id}:${req.status}`);
                const isApproved = req.status === 'approved';

                return (
                  <div
                    key={req.id}
                    className={`px-5 py-3 text-xs space-y-1 ${
                      isUnreadForUser ? 'bg-blue-50/40' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {isApproved ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Approved</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <XCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Rejected</span>
                          </span>
                        )}
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-medium text-slate-800">
                          {req.requestType === 'delete' ? 'Delete' : 'Edit'} #{serial}
                        </span>
                        {!isSectionUser && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-600">{req.requestedByInspector}</span>
                          </>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                        {formatTimestamp(req.reviewedAt || req.updatedAt)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {req.reviewedBy ? `Reviewed by ${req.reviewedBy}` : 'Reviewed by Admin'}
                      {req.reviewNote ? ` · Note: ${req.reviewNote}` : ''}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:rounded-b-lg">
          <button
            type="button"
            onClick={() => {
              if (isSectionUser) onMarkAllRead();
              onClose();
              onOpenDefectLog();
            }}
            className="text-xs font-semibold text-[#0b1f3b] hover:underline cursor-pointer"
          >
            Open Defect Notes Log →
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] rounded-md border border-slate-300 bg-white px-3.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
