import React, { useState } from 'react';
import { Plus, ExternalLink, Calendar, MessageSquare, Edit3, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch, formatBritishDate, LEAD_STATUSES } from '../lib/api';
import type { BusinessProfile, LeadItem, LeadStatus, TeamMember } from '../types';

interface LeadsViewProps {
  leads: LeadItem[];
  teamMembers: TeamMember[];
  activeProfile: BusinessProfile | null;
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
}

export function LeadsView({ leads, teamMembers, activeProfile, currentUser, onRefresh }: LeadsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | LeadStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'High' | 'Medium' | 'Low'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLead, setSelectedLead] = useState<LeadItem | null>(leads[0] ?? null);
  const [noteText, setNoteText] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadItem | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [newCustomer, setNewCustomer] = useState('');
  const [newService, setNewService] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<'High' | 'Medium' | 'Low'>('High');
  const [newAssignedTo, setNewAssignedTo] = useState(teamMembers[0]?.name ?? currentUser.name);

  const filtered = leads.filter((l) => {
    if (statusFilter !== 'all' && l.status !== statusFilter) return false;
    if (priorityFilter !== 'all' && l.priority !== priorityFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        l.customerName.toLowerCase().includes(q) ||
        l.requestedService.toLowerCase().includes(q) ||
        l.location.toLowerCase().includes(q) ||
        l.enquiryDescription.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeLead = filtered.find((l) => l.id === selectedLead?.id) ?? filtered[0] ?? null;

  async function handleUpdateLead(id: string, patch: Partial<LeadItem>) {
    setFeedback(null);
    try {
      await apiFetch(`/api/leads/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Lead updated.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update lead.' });
    }
  }

  async function handleSaveEditLead(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLead) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/leads/${editingLead.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          customerName: editingLead.customerName,
          requestedService: editingLead.requestedService,
          location: editingLead.location,
          contactInfo: editingLead.contactInfo,
          priority: editingLead.priority,
          enquiryDescription: editingLead.enquiryDescription,
        }),
      });
      setEditingLead(null);
      await onRefresh();
      setFeedback({ type: 'success', message: 'Lead details updated.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save lead changes.' });
    }
  }

  async function handleDeleteLead(lead: LeadItem) {
    setFeedback(null);
    try {
      await apiFetch(`/api/leads/${lead.id}`, { method: 'DELETE' });
      setSelectedLead(null);
      await onRefresh();
      setFeedback({ type: 'success', message: `Removed lead for ${lead.customerName}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to delete lead.' });
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLead || !noteText.trim()) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/leads/${activeLead.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ text: noteText }),
      });
      setNoteText('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Follow-up note added.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save note.' });
    }
  }

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          businessProfileId: activeProfile?.id,
          customerName: newCustomer,
          requestedService: newService,
          location: newLocation,
          contactInfo: newContact,
          enquiryDescription: newDesc,
          priority: newPriority,
          assignedTo: newAssignedTo || teamMembers[0]?.name || currentUser.name,
        }),
      });
      const createdName = newCustomer;
      setShowNewModal(false);
      setNewCustomer('');
      setNewService('');
      setNewLocation('');
      setNewContact('');
      setNewDesc('');
      await onRefresh();
      setFeedback({ type: 'success', message: `Added new lead for ${createdName}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to create lead.' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">AI Lead Management CRM</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tracks genuine customer enquiries from Nextdoor posts and discussions with full consent-based contact records.
          </p>
        </div>

        {currentUser.permissions.canManageLeads && (
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Lead</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
              statusFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            All ({leads.length})
          </button>
          {LEAD_STATUSES.map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                statusFilter === st ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | 'High' | 'Medium' | 'Low')}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Priorities</option>
            <option value="High">High Priority</option>
            <option value="Medium">Medium Priority</option>
            <option value="Low">Low Priority</option>
          </select>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search customer, service, or postcode..."
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-56"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Leads Table */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Requested Service</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                      No leads match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((lead) => (
                    <tr
                      key={lead.id}
                      onClick={() => setSelectedLead(lead)}
                      className={`cursor-pointer transition-colors ${
                        activeLead?.id === lead.id
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/20'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{lead.customerName}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{lead.requestedService}</td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{lead.location}</td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            lead.priority === 'High'
                              ? 'text-red-600 dark:text-red-400 font-medium'
                              : lead.priority === 'Medium'
                                ? 'text-amber-600 dark:text-amber-400 font-medium'
                                : 'text-slate-500'
                          }
                        >
                          {lead.priority}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">{lead.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Lead Detail Panel */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          {!activeLead ? (
            <div className="text-sm text-slate-500 dark:text-slate-400">Select a lead to view details, notes, and history.</div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">{activeLead.customerName}</h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeLead.location} · Identified {formatBritishDate(activeLead.dateIdentified)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {currentUser.permissions.canManageLeads && (
                    <>
                      <button
                        onClick={() => setEditingLead(activeLead)}
                        title="Edit lead details"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteLead(activeLead)}
                        title="Delete lead"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <a
                    href={activeLead.discussionLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    <span>Thread</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-800/50 rounded-lg p-3.5">
                {activeLead.enquiryDescription}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Lead Status</label>
                  <select
                    value={activeLead.status}
                    disabled={!currentUser.permissions.canManageLeads}
                    onChange={(e) => handleUpdateLead(activeLead.id, { status: e.target.value as LeadStatus })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {LEAD_STATUSES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Assigned Team Member</label>
                  <select
                    value={activeLead.assignedTo}
                    disabled={!currentUser.permissions.canManageLeads}
                    onChange={(e) => handleUpdateLead(activeLead.id, { assignedTo: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {teamMembers.map((tm) => (
                      <option key={tm.id} value={tm.name}>{tm.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Follow-up Reminder</label>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="date"
                      value={activeLead.followUpDate ?? ''}
                      disabled={!currentUser.permissions.canManageLeads}
                      onChange={(e) => handleUpdateLead(activeLead.id, { followUpDate: e.target.value || null })}
                      className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Voluntary Contact Info</label>
                  <div className="text-slate-800 dark:text-slate-200 truncate py-1">{activeLead.contactInfo}</div>
                </div>
              </div>

              {/* Follow-up Notes */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Follow-up Notes ({activeLead.notes.length})</span>
                </div>

                {currentUser.permissions.canManageLeads && (
                  <form onSubmit={handleAddNote} className="flex gap-2">
                    <input
                      type="text"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Add call or quote note..."
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button type="submit" className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                      Save
                    </button>
                  </form>
                )}

                <div className="space-y-2 max-h-36 overflow-y-auto">
                  {activeLead.notes.map((n) => (
                    <div key={n.id} className="text-xs bg-slate-50 dark:bg-slate-800/40 rounded-lg p-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                        {n.author} · {formatBritishDate(n.createdAt)}
                      </div>
                      <div className="text-slate-800 dark:text-slate-200">{n.text}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Activity History */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-white mb-2">Activity History</div>
                <ul className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {activeLead.activityHistory.map((h, i) => (
                    <li key={i}>· {h}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Edit Lead Modal */}
      {editingLead && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditLead}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Edit Lead</h3>
            <input
              type="text"
              required
              placeholder="Customer Name"
              value={editingLead.customerName}
              onChange={(e) => setEditingLead({ ...editingLead, customerName: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              required
              placeholder="Requested Service"
              value={editingLead.requestedService}
              onChange={(e) => setEditingLead({ ...editingLead, requestedService: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Location"
                value={editingLead.location}
                onChange={(e) => setEditingLead({ ...editingLead, location: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={editingLead.priority}
                onChange={(e) => setEditingLead({ ...editingLead, priority: e.target.value as 'High' | 'Medium' | 'Low' })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="High">High Priority</option>
                <option value="Medium">Medium Priority</option>
                <option value="Low">Low Priority</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Voluntary Contact Info"
              value={editingLead.contactInfo}
              onChange={(e) => setEditingLead({ ...editingLead, contactInfo: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <textarea
              rows={3}
              required
              value={editingLead.enquiryDescription}
              onChange={(e) => setEditingLead({ ...editingLead, enquiryDescription: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Save Lead
              </button>
            </div>
          </form>
        </div>
      )}

      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateLead}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Record New Lead</h3>
            <input
              type="text"
              required
              placeholder="Customer Name"
              value={newCustomer}
              onChange={(e) => setNewCustomer(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              required
              placeholder="Requested Service"
              value={newService}
              onChange={(e) => setNewService(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                list="leads-surrey-locations"
                placeholder="Location / Postcode"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <datalist id="leads-surrey-locations">
                {(activeProfile?.serviceAreas ?? []).map((area) => (
                  <option key={area} value={area} />
                ))}
              </datalist>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as 'High' | 'Medium' | 'Low')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="High">High Priority</option>
                <option value="Medium">Medium Priority</option>
                <option value="Low">Low Priority</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Voluntary Contact Info (if provided)"
                value={newContact}
                onChange={(e) => setNewContact(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={newAssignedTo}
                onChange={(e) => setNewAssignedTo(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.name}>{m.name}</option>
                ))}
              </select>
            </div>
            <textarea
              rows={3}
              required
              placeholder="Enquiry details..."
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Create Lead
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
