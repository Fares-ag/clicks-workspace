import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useGetJobByIdQuery, useGetJobRepairsQuery, useUpdateJobMutation, useLazyDownloadJobReceiptQuery, useHoldJobMutation, useResumeJobMutation, useCompleteJobMutation, useCancelJobMutation, useApproveHoldRequestMutation, useRejectHoldRequestMutation, useMarkGarageReadyMutation, useResolveJobLocationMutation } from "../../store/jobApi";
import LocationPreview from "../../components/LocationPreview.jsx";
import { marketTimeZone } from "../../utils/marketTime";
import { useGetAssignmentRosterQuery } from "../../store/technicianApi";
import SuccessModal from "../../components/SuccessModal";
import ReassignJobModal from "../../components/ReassignJobModal.jsx";
import InspectionFeePanel from "../../components/InspectionFeePanel.jsx";
import { InsurerCaseLine, InsurerLateReason, InsurerTag, TowDestinationPanel } from "../../components/InsurerCover.jsx";
import { CustomerCalls } from "../../components/PhoneCalls.jsx";
import { canReassignJob, jobReassignReasonLabel } from "../../utils/jobReassign.js";
import "../../components/ConfirmationModal.css";
import { useAdminSocket } from "../../context/AdminSocketContext.jsx";
import "./JobDetails.css";
import { jobTypeLabel, matchesJobTypeExpertise } from "../../constants/jobTypes";
import { isSourceLockedJob, formatJobSourceLabel } from "../../utils/jobOrigin.js";
import { getJobStatusCssClass, getJobStatusLabel } from "../../utils/jobStatusLabels";
import { curCode, curShort, currentMarket } from "../../utils/market";
import TechnicianAvatar from "../../components/TechnicianAvatar.jsx";

const HOLDABLE_STATUSES = ["accepted", "en_route", "arrived", "in_progress"];
const COMPLETABLE_STATUSES = ["pending", "assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];
import { getJobDisplayId } from "../../utils/jobLabel.js";
import {
  formatJobLocationDisplay,
  buildJobMapsLink,
} from "../../utils/formatJobLocationDisplay.js";
import JobProgressTimeline from "./JobProgressTimeline.jsx";
import JobPaymentSection from "../Payments/JobPaymentSection.jsx";
import { useAdminRole } from "../../utils/adminRoles";

function getJobVehicleInfo(job) {
  if (!job) return null;
  const cv = job.customer_vehicle_id;
  if (cv && typeof cv === "object") {
    return {
      make: cv.vehicle_make?.makeName || job.vehicleMake || "",
      model: cv.vehicle_model?.modelName || job.vehicleModel || "",
      year: cv.year ?? job.vehicleYear ?? null,
      licensePlate: cv.plate_number || job.licensePlate || "",
    };
  }
  return {
    make: job.vehicleMake || "",
    model: job.vehicleModel || "",
    year: job.vehicleYear ?? null,
    licensePlate: job.licensePlate || "",
  };
}


/**
 * Where the technician's phone was at a step of the job. The server keeps
 * two: where the work was started and where it was completed (a job can
 * begin in Doha and be delivered in Al Khor).
 */
function stepPoint(place) {
  const lat = Number(place?.latitude);
  const lng = Number(place?.longitude);
  if (!place || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, area: String(place.area || "").trim() };
}

/** Metres between two step places, in a straight line; null when either is missing. */
function metersApart(a, b) {
  const p = stepPoint(a);
  const q = stepPoint(b);
  if (!p || !q) return null;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(q.lat - p.lat);
  const dLng = rad(q.lng - p.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(p.lat)) * Math.cos(rad(q.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function StepPlace({ label, place }) {
  const point = stepPoint(place);
  if (!point) return null;
  const coords = `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
  return (
    <div className="job-details-location job-details-step-place">
      <span className="job-details-step-label">{label}</span>
      <a
        href={`https://www.google.com/maps?q=${point.lat},${point.lng}`}
        target="_blank"
        rel="noopener noreferrer"
        className="job-details-location-link"
        title={coords}
      >
        {point.area || coords}
      </a>
    </div>
  );
}

function JobDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { socket } = useAdminSocket() || {};
  const { data, isLoading, error, refetch } = useGetJobByIdQuery(id);
  const { data: repairsData } = useGetJobRepairsQuery(id);
  const { data: techniciansData, refetch: refetchTechnicians } = useGetAssignmentRosterQuery();
  const [updateJob] = useUpdateJobMutation();
  const [resolveJobLocation] = useResolveJobLocationMutation();
  const [holdJob] = useHoldJobMutation();
  const [resumeJob] = useResumeJobMutation();
  const [completeJob] = useCompleteJobMutation();
  const [cancelJobRequest] = useCancelJobMutation();
  const { isFullAdmin, role: adminRole } = useAdminRole();
  const [approveHoldRequest] = useApproveHoldRequestMutation();
  const [rejectHoldRequest] = useRejectHoldRequestMutation();
  const [downloadJobReceipt, { isFetching: downloadingReceipt }] = useLazyDownloadJobReceiptQuery();
  
  const [cancelling, setCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonText, setCancelReasonText] = useState('');
  // Paid jobs: the server requires a refund decision from a Super Admin / Admin.
  const [cancelRefund, setCancelRefund] = useState('full');
  const [cancelRefundAmount, setCancelRefundAmount] = useState('');
  const [cancelRefundReason, setCancelRefundReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [showRejectHoldModal, setShowRejectHoldModal] = useState(false);
  const [rejectHoldNote, setRejectHoldNote] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [holdReturnDate, setHoldReturnDate] = useState('');
  const [holding, setHolding] = useState(false);
  const [approvingHoldRequest, setApprovingHoldRequest] = useState(false);
  const [rejectingHoldRequest, setRejectingHoldRequest] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [completeNotes, setCompleteNotes] = useState('');
  const [completeJobRef, setCompleteJobRef] = useState('');
  const [completing, setCompleting] = useState(false);
  const [selectedTechnician, setSelectedTechnician] = useState(null);
  const [showTechDropdown, setShowTechDropdown] = useState(false);
  const [techSearch, setTechSearch] = useState("");
  const [editingEstimate, setEditingEstimate] = useState(false);
  const [estimateValue, setEstimateValue] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [successMessage, setSuccessMessage] = useState({ title: "", subtitle: "" });
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationValue, setLocationValue] = useState("");
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationError, setLocationError] = useState("");
  // The words beside the pin and the note the technician reads.
  const [labelValue, setLabelValue] = useState("");
  const [noteValue, setNoteValue] = useState("");
  const techDropdownRef = useRef(null);
  const [showReassignModal, setShowReassignModal] = useState(false);

  const job = data?.job;
  const reassignAllowed = canReassignJob(job);
  const canPickInitialTechnician =
    job &&
    !job.assignedTechnician &&
    !job.legacyTechnicianName?.trim() &&
    !["completed", "cancelled"].includes(job.job_status);
  const technicianFieldLocked = Boolean(job?.assignedTechnician) && !canPickInitialTechnician;
  // An SOS job waiting for its inspection fee is given out by the fee flow;
  // the server refuses a plain assignment (dispatcher QA, 28 Nov).
  const feeDue = job?.inspection_fee?.status === "due";
  const [markGarageReady] = useMarkGarageReadyMutation();
  const [garageReadying, setGarageReadying] = useState(false);
  const handleGarageReady = async () => {
    if (!job?._id) return;
    if (!window.confirm("Mark the car as ready at the garage? The technician is told to pick it up and return it.")) return;
    setGarageReadying(true);
    try {
      await markGarageReady({ id: job._id }).unwrap();
      refetch();
    } catch (err) {
      alert(err?.data?.message || err?.data?.error || "Could not mark the car ready");
    } finally {
      setGarageReadying(false);
    }
  };
  const repairsFromDetail = data?.repairs;
  const repairsFromQuery = repairsData?.repairs;
  const repairs =
    (repairsFromQuery?.length ? repairsFromQuery : repairsFromDetail) || [];
  const technicians = techniciansData?.technicians || [];
  const vehicleInfo = getJobVehicleInfo(job);
  const jobDuration = data?.jobDuration || null;
  const estimateTimes = data?.estimateTimes || { adminEstimateTime: null, technicianEstimateTime: null };

  const computedFinancials = React.useMemo(() => {
    if (!job) return null;
    const base = Number(job.price) || 0;
    const distanceFee = job.distance_km ? job.distance_km * 2 : 0;
    const timeFee =
      job.dateTime && new Date(job.dateTime).getUTCHours() >= 20 ? 20 : 0;
    const repairsTotal = repairs.reduce(
      (s, r) => s + (Number(r.price) || 0) * (Number(r.quantity) || 1),
      0
    );
    const totalCost = repairs.reduce(
      (s, r) => s + (Number(r.cost) || 0) * (Number(r.quantity) || 1),
      0
    );
    const currentEstimate = base + distanceFee + timeFee + repairsTotal;
    return {
      currentEstimate,
      totalCost,
      serviceCharge: distanceFee + timeFee,
      currentProfit: currentEstimate - totalCost,
      isPaid: job.payment_status === "paid",
    };
  }, [job, repairs]);

  const financials = data?.financials || computedFinancials || {
    currentEstimate: 0,
    totalCost: 0,
    serviceCharge: 0,
    currentProfit: 0,
    isPaid: false,
    finalAmount: null,
  };

  // Listen on the shared admin socket for cancel confirmations.
  useEffect(() => {
    if (!socket || !id) return undefined;

    const onJobCancelled = (data) => {
      if (data.job_id === id) {
        refetch();
      }
    };

    const onJobStatusUpdated = (data) => {
      if (String(data?.job_id) === String(id)) {
        refetch();
      }
    };

    const onError = (data) => {
      alert(data.message || "An error occurred");
      setCancelling(false);
    };

    socket.on("jobCancelled", onJobCancelled);
    socket.on("jobStatusUpdated", onJobStatusUpdated);
    socket.on("error", onError);

    return () => {
      socket.off("jobCancelled", onJobCancelled);
      socket.off("jobStatusUpdated", onJobStatusUpdated);
      socket.off("error", onError);
    };
  }, [id, refetch, socket]);

  // Initialize selected technician from job data
  useEffect(() => {
    if (job?.assignedTechnician) {
      setSelectedTechnician(job.assignedTechnician);
    } else {
      setSelectedTechnician(null);
    }
    if (job?.estimate) {
      setEstimateValue(job.estimate);
    }
  }, [job]);

  // Handle click outside to close dropdown
  useEffect(() => {
    function handleClickOutside(event) {
      if (techDropdownRef.current && !techDropdownRef.current.contains(event.target)) {
        setShowTechDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filter technicians by search, expertise matching job type, online/on_job status
  const filteredTechnicians = technicians.filter(tech => {
    const fullName = `${tech.firstName} ${tech.lastName}`.toLowerCase();
    const matchesSearch = fullName.includes(techSearch.toLowerCase());
    const isApproved = tech.applicationStatus === 'Approved';
    const isAvailable = tech.currentStatus === 'Online' || tech.currentStatus === 'On Job';
    
    // Map job type to required expertise
    const techExpertise = tech.expertise || [];
    const matchesExpertise = job?.jobType
      ? matchesJobTypeExpertise(job.jobType, techExpertise)
      : true;
    
    return matchesSearch && isApproved && isAvailable && matchesExpertise;
  });

  // Handle technician selection
  const handleTechnicianSelect = (tech) => {
    setSelectedTechnician(tech);
    setShowTechDropdown(false);
    setTechSearch("");
  };

  const handleSave = async () => {
    try {
  const result = await updateJob({
        id: job._id,
        assignedTechnician: selectedTechnician?._id || null
      }).unwrap();
      
      if (result?.signatureCleared) {
        setSuccessMessage({
          title: "Signature cleared",
          subtitle: "Customer details changed — the technician must re-collect the signature before complete."
        });
      } else {
        setSuccessMessage({
          title: "Job Updated Successfully",
          subtitle: "The technician has been assigned to this job."
        });
      }
      setShowSuccessModal(true);
      refetch();
    } catch (err) {
      console.error('Failed to update job:', err);
      alert(err?.data?.message || 'Failed to update job');
    }
  };

  // Handle update estimate
  const handleUpdateEstimate = async () => {
    try {
      const newEstimate = parseFloat(estimateValue);
      if (isNaN(newEstimate) || newEstimate < 0) {
        alert('Please enter a valid estimate amount');
        return;
      }
      
      await updateJob({
        id: job._id,
        estimate: newEstimate
      }).unwrap();
      
      setEditingEstimate(false);
      alert('Estimate updated successfully');
      refetch();
    } catch (err) {
      console.error('Failed to update estimate:', err);
      alert('Failed to update estimate');
    }
  };

  // Inline job-location edit (PUT /jobs/:id with { location } only).
  // The API re-geocodes, updates locationCoordinates and clears any customer
  // signature; completed jobs are rejected server-side (400).
  const startEditLocation = () => {
    setLocationValue(String(job?.location || ""));
    setLabelValue(String(job?.location_label || ""));
    setNoteValue(String(job?.customer_note || ""));
    setLocationError("");
    setEditingLocation(true);
  };

  const cancelEditLocation = () => {
    setEditingLocation(false);
    setLocationError("");
  };

  const handleSaveLocation = async () => {
    const next = locationValue.trim();
    if (!next) {
      setLocationError("Enter an address, lat,lng, or a Google Maps / Waze link");
      return;
    }
    setSavingLocation(true);
    setLocationError("");
    try {
      // Send the place only when it changed (the server then re-reads it and
      // replaces the words beside the pin unless new ones are given here).
      const body = { id: job._id };
      const placeChanged = next !== String(job?.location || "").trim();
      if (placeChanged) body.location = next;
      // The words beside the pin go only when they were edited. Sending them
      // back unchanged with a new place kept the OLD place's words next to the
      // new pin; left out, the server takes the words of the new place.
      if (labelValue.trim() !== String(job?.location_label || "").trim()) {
        body.location_label = labelValue.trim();
      }
      // Another customer's job on exactly this point is almost always a place
      // carried over by mistake: ask first (location QA, 29 Nov 2026).
      if (placeChanged) {
        let others = [];
        try {
          const preview = await resolveJobLocation({ location: next, jobId: job._id }).unwrap();
          others = preview?.same_place_jobs || [];
        } catch (_) {
          // The save below reports an unreadable place in its own words.
        }
        if (others.length) {
          const list = others
            .map((o) => `#${o.job_reference}${o.client_name ? ` (${o.client_name})` : ""}`)
            .join(", ");
          const ok = window.confirm(
            `This is exactly the same place as job ${list}, another customer's job.

` +
              "Save it for this job anyway?"
          );
          if (!ok) {
            setSavingLocation(false);
            return;
          }
        }
      }
      if (noteValue.trim() !== String(job?.customer_note || "").trim()) {
        body.customer_note = noteValue.trim();
      }
      if (Object.keys(body).length === 1) {
        setEditingLocation(false);
        return;
      }
      const result = await updateJob(body).unwrap();
      setEditingLocation(false);
      setSuccessMessage(
        result?.signatureCleared
          ? {
              title: "Location updated — signature cleared",
              subtitle: "The technician must re-collect the customer signature before completing.",
            }
          : {
              title: "Location updated",
              subtitle: "The maps link now points to the new location.",
            }
      );
      setShowSuccessModal(true);
      refetch();
    } catch (err) {
      console.error("Failed to update location:", err);
      setLocationError(
        err?.data?.message || err?.data?.error || "Failed to update location"
      );
    } finally {
      setSavingLocation(false);
    }
  };

  // Use financials from API response
  const dispatcherEstimate = financials.dispatcherEstimate || 0;
  const technicianEstimate = financials.technicianEstimate || 0;
  const finalPrice = financials.finalPrice || 0;
  const currentEstimate = financials.currentEstimate || 0;
  const totalCost = financials.totalCost || 0;
  const serviceCharge = financials.serviceCharge || 0;
  const currentProfit = financials.currentProfit !== undefined ? financials.currentProfit : 0;
  const isPaid = financials.isPaid || false;

  const resetCancelForm = () => {
    setShowCancelModal(false);
    setCancelReason('');
    setCancelReasonText('');
    setCancelRefund('full');
    setCancelRefundAmount('');
    setCancelRefundReason('');
    setCancelError('');
  };

  // Handle cancel job - show confirmation modal
  const handleCancelJob = () => {
    if (!job) return;
    setCancelError('');
    setShowCancelModal(true);
  };

  const cancelIsPaid = job?.payment_status === 'paid';

  // Confirm cancel job — POST /jobs/:id/cancel (shared cancel service). The
  // generic PUT refuses status "cancelled" (USE_DEDICATED_ENDPOINT).
  const confirmCancelJob = async () => {
    const reason = cancelReason === 'Other'
      ? (cancelReasonText.trim() || 'Cancelled by admin')
      : (cancelReason || 'Cancelled by admin');
    const body = { id: job._id, reason };
    if (cancelIsPaid) {
      body.refund = cancelRefund;
      body.refund_reason = cancelRefundReason.trim() || reason;
      if (cancelRefund === 'partial') {
        const amount = Number(cancelRefundAmount);
        if (!(amount > 0)) {
          setCancelError('Enter the refund amount');
          return;
        }
        body.refund_amount = amount;
      }
    }

    setCancelling(true);
    setCancelError('');
    try {
      const res = await cancelJobRequest(body).unwrap();
      const decision = res?.refund?.decision;
      const requestError = res?.job?.cancellation_refund?.request_error;
      resetCancelForm();
      setSuccessMessage({
        title: res?.already_cancelled ? 'Job was already cancelled' : 'Job cancelled',
        subtitle: !decision
          ? 'The technician was released and the customer notified.'
          : decision === 'none'
            ? 'No refund will be made.'
            : requestError
              ? `The refund case could not be opened: ${requestError}. Request it from Payment & refunds.`
              : 'A refund case was opened. Another Super Admin must approve it before money moves.',
      });
      setShowSuccessModal(true);
      refetch();
    } catch (err) {
      setCancelError(err?.data?.message || err?.data?.error || 'Failed to cancel job');
    } finally {
      setCancelling(false);
    }
  };

  const handleHoldJob = () => {
    setHoldReason('');
    setHoldReturnDate('');
    setShowHoldModal(true);
  };

  const confirmHoldJob = async () => {
    const reason = holdReason.trim();
    if (!reason || !job) return;
    setHolding(true);
    try {
      await holdJob({
        id: job._id,
        reason,
        scheduled_return_at: holdReturnDate || undefined,
      }).unwrap();
      setShowHoldModal(false);
      setHoldReason('');
      setHoldReturnDate('');
      refetch();
    } catch (err) {
      alert(err?.data?.message || err?.data?.error || err?.message || 'Failed to put job on hold');
    } finally {
      setHolding(false);
    }
  };

  const handleResumeJob = async () => {
    if (!job) return;
    setResuming(true);
    try {
      await resumeJob(job._id).unwrap();
      refetch();
    } catch (err) {
      alert(err?.data?.message || err?.data?.error || err?.message || 'Failed to resume job');
    } finally {
      setResuming(false);
    }
  };

  const confirmCompleteJob = async () => {
    if (!job) return;
    setCompleting(true);
    try {
      await completeJob({
        id: job._id,
        completion_notes: completeNotes.trim() || undefined,
        job_reference: completeJobRef.trim() || undefined,
      }).unwrap();
      setShowCompleteModal(false);
      setCompleteNotes('');
      setCompleteJobRef('');
      setSuccessMessage({
        title: 'Job marked as completed',
        subtitle: 'The job status is now Completed.',
      });
      setShowSuccessModal(true);
      refetch();
    } catch (err) {
      alert(err?.data?.message || err?.data?.error || err?.message || 'Failed to complete job');
    } finally {
      setCompleting(false);
    }
  };

  const handleApproveHoldRequest = async () => {
    if (!job) return;
    setApprovingHoldRequest(true);
    try {
      await approveHoldRequest({ id: job._id }).unwrap();
      // Other dispatchers' hold-request popups for this job close at once.
      socket?.emit("adminHandled", { kind: "hold_request", id: String(job._id) });
      refetch();
    } catch (err) {
      alert(err?.data?.message || err?.data?.error || err?.message || 'Failed to approve hold request');
    } finally {
      setApprovingHoldRequest(false);
    }
  };

  const confirmRejectHoldRequest = async () => {
    if (!job) return;
    setRejectingHoldRequest(true);
    try {
      await rejectHoldRequest({
        id: job._id,
        note: rejectHoldNote.trim() || undefined,
      }).unwrap();
      setShowRejectHoldModal(false);
      setRejectHoldNote('');
      socket?.emit("adminHandled", { kind: "hold_request", id: String(job._id) });
      refetch();
    } catch (err) {
      // Someone else decided first: close the dialog, show the job as it is.
      if (err?.status === 409) {
        setShowRejectHoldModal(false);
        refetch();
      }
      alert(err?.data?.message || err?.data?.error || err?.message || 'Failed to reject hold request');
    } finally {
      setRejectingHoldRequest(false);
    }
  };

  const handleDownloadReceipt = async () => {
    if (!job || job.job_status !== 'completed') {
      alert('Receipt can only be downloaded for completed jobs');
      return;
    }

    try {
      const blob = await downloadJobReceipt(id).unwrap();
      if (!(blob instanceof Blob) || blob.size < 8) {
        throw new Error('Receipt PDF was empty');
      }
      const header = await blob.slice(0, 5).text();
      if (header !== '%PDF-') {
        throw new Error('Receipt PDF was empty');
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const ref = String(job.job_reference || job._id || 'receipt').replace(/[^\w.-]+/g, '-');
      link.href = url;
      link.download = `sanad-receipt-${ref}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error downloading receipt:', error);
      const message =
        error?.data?.error ||
        error?.data?.message ||
        error?.message ||
        'Failed to download receipt';
      alert(`Failed to download receipt: ${message}`);
    }
  };

  if (isLoading) {
    return <div className="job-details-loading">Loading...</div>;
  }

  if (error || !job) {
    return <div className="job-details-error">Job not found</div>;
  }

  // Format date and time
  const jobDate = new Date(job.dateTime);
  // Day/month/year in the market's time, like the jobs list (this page
  // showed 11/28/2026 in the PC's zone beside a list showing 28/11/2026).
  const formattedDate = jobDate.toLocaleDateString('en-GB', {
    timeZone: marketTimeZone(),
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
  const formattedTime = jobDate.toLocaleTimeString('en-US', {
    timeZone: marketTimeZone(),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });

  const statusCssClass = getJobStatusCssClass(job.job_status);
  const statusLabel = getJobStatusLabel(job.job_status);
  const leadRef = job.lead_id;
  const leadId =
    leadRef && typeof leadRef === "object"
      ? leadRef._id
      : leadRef || null;
  const leadInternalNotes =
    leadRef && typeof leadRef === "object"
      ? String(leadRef.internalNotes || "").trim()
      : "";

  return (
    <div className="job-details-container">
      <h1 className="job-details-page-header">Job Management</h1>
      
      <div className="job-details-card">
        <div className="job-details-header">
          <h2 className="job-details-title">Job Details</h2>
          <span className="job-details-header-jobid" title="Job ID">
            {getJobDisplayId(job)}
          </span>
          <InsurerTag insurer={job.insurer} />
        </div>

        <div className="job-details-content">
          <InsurerCaseLine insurer={job.insurer} />
          <TowDestinationPanel job={job} />
          <InsurerLateReason
            job={job}
            canEdit={isFullAdmin || adminRole === "Job Dispatcher"}
            onSave={(text) => updateJob({ id: job._id, insurer_late_reason: text }).unwrap()}
          />
          <InspectionFeePanel job={job} />
          {/* Job Information Section */}
          <div className="job-details-section">
            <div className="job-details-section-left">
              <h3 className="job-details-section-title">Job Information</h3>
              
              <div className="job-details-info-grid">
                <div className="job-details-info-column">
                  <div className="job-details-info-group">
                    <span className="job-details-label">Job ID</span>
                    <span className="job-details-value">{getJobDisplayId(job)}</span>
                  </div>
                  
                  <div className="job-details-info-group">
                    <span className="job-details-label">Job Location</span>
                    <div className="job-details-location">
                      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                        <path d="M9 9.75C10.2426 9.75 11.25 8.74264 11.25 7.5C11.25 6.25736 10.2426 5.25 9 5.25C7.75736 5.25 6.75 6.25736 6.75 7.5C6.75 8.74264 7.75736 9.75 9 9.75Z" stroke="#5A5A5A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        <path d="M9 16.5C9 16.5 15 11.625 15 7.5C15 4.18629 12.3137 1.5 9 1.5C5.68629 1.5 3 4.18629 3 7.5C3 11.625 9 16.5 9 16.5Z" stroke="#5A5A5A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      <a
                        href={buildJobMapsLink(job)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="job-details-location-link"
                      >
                        {formatJobLocationDisplay(job)}
                      </a>
                    </div>
                    {(job.location_label || job.customer_note) && !editingLocation && (
                      <div className="job-details-location-words">
                        {job.location_label && (
                          <div>
                            <span className="job-details-label">Place, as typed</span>{" "}
                            {job.location_label}
                          </div>
                        )}
                        {job.customer_note && (
                          <div>
                            <span className="job-details-label">Note for the technician</span>{" "}
                            {job.customer_note}
                          </div>
                        )}
                      </div>
                    )}
                    {job.job_status === "completed" ? (
                      <span className="job-details-location-helper">
                        Location cannot be changed after completion
                      </span>
                    ) : editingLocation ? (
                      <div className="job-details-location-edit">
                        <input
                          type="text"
                          className="job-details-input job-details-location-input"
                          value={locationValue}
                          onChange={(e) => setLocationValue(e.target.value)}
                          placeholder="Address, lat/lng, or Google Maps / Waze link"
                          disabled={savingLocation}
                          autoFocus
                        />
                        <LocationPreview
                          value={
                            locationValue.trim() !== String(job?.location || "").trim() ? locationValue : ""
                          }
                        />
                        <input
                          type="text"
                          className="job-details-input job-details-location-input"
                          value={labelValue}
                          onChange={(e) => setLabelValue(e.target.value)}
                          placeholder="Place in words (building, street, area) — shown to the technician"
                          maxLength={500}
                          disabled={savingLocation}
                        />
                        <input
                          type="text"
                          className="job-details-input job-details-location-input"
                          value={noteValue}
                          onChange={(e) => setNoteValue(e.target.value)}
                          placeholder="Note for the technician (gate code, floor, landmark)"
                          maxLength={500}
                          disabled={savingLocation}
                        />
                        <div className="job-details-location-edit-actions">
                          <button
                            type="button"
                            className="job-details-btn job-details-btn-primary"
                            onClick={handleSaveLocation}
                            disabled={savingLocation}
                          >
                            {savingLocation ? "Saving…" : "Save location"}
                          </button>
                          <button
                            type="button"
                            className="job-details-btn job-details-btn-secondary"
                            onClick={cancelEditLocation}
                            disabled={savingLocation}
                          >
                            Cancel
                          </button>
                        </div>
                        {locationError && (
                          <span className="job-details-location-error">{locationError}</span>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="job-details-location-edit-link"
                        onClick={startEditLocation}
                      >
                        Edit location
                      </button>
                    )}
                  </div>
                  
                  {(stepPoint(job.started_location) || stepPoint(job.completed_location)) && (
                    <div className="job-details-info-group">
                      <span className="job-details-label">Where the work was done</span>
                      <StepPlace label="Started" place={job.started_location} />
                      <StepPlace label="Completed" place={job.completed_location} />
                      {(() => {
                        const apart = metersApart(job.started_location, job.completed_location);
                        if (apart == null || apart < 500) return null;
                        return (
                          <span className="job-details-location-helper">
                            Completed {(apart / 1000).toFixed(apart < 10000 ? 1 : 0)} km from where it
                            was started
                          </span>
                        );
                      })()}
                    </div>
                  )}

                  {job.job_status === 'completed' && job.completed_at && (
                    <div className="job-details-info-group">
                      <span className="job-details-label">Completion Date</span>
                      <span className="job-details-value">
                        {new Date(job.completed_at).toLocaleDateString('en-US', { 
                          year: 'numeric', 
                          month: 'short', 
                          day: 'numeric',
                          timeZone: currentMarket().timezone
                        })} - {new Date(job.completed_at).toLocaleTimeString('en-US', { 
                          hour: '2-digit', 
                          minute: '2-digit',
                          second: '2-digit',
                          hour12: true,
                          timeZone: currentMarket().timezone
                        })}
                      </span>
                    </div>
                  )}
                </div>

                <div className="job-details-info-column">
                  <div className="job-details-info-group">
                    <span className="job-details-label">Date & Time</span>
                    <span className="job-details-value">{formattedDate} - {formattedTime}</span>
                  </div>
                  
                  <div className="job-details-info-group">
                    <span className="job-details-label">Job Status</span>
                    <span className={`job-details-status-badge ${statusCssClass}`}>
                      {statusLabel}
                    </span>
                    <JobProgressTimeline job={job} />
                  </div>

                  <div className="job-details-info-group">
                    <span className="job-details-label">Job type</span>
                    <span className="job-details-value">
                      {jobTypeLabel(job.jobType) || job.jobType || "—"}
                    </span>
                  </div>
                  
                  {jobDuration && job.job_status === 'completed' && (
                    <div className="job-details-info-group">
                      <span className="job-details-label">Job Duration</span>
                      <span className="job-details-value">
                        {jobDuration.formatted}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <h3 className="job-details-section-title">
                Client Details
                {(job.business_id || job.businessName || /business\s*portal/i.test(job.source?.mainSourceName || '')) && (
                  <span className="job-details-business-tag" title="Business portal job">
                    {job.businessName?.trim() || 'Business'}
                  </span>
                )}
                {(job.created_by_technician || job.createdByTechnicianName || /technician\s*app/i.test(job.source?.mainSourceName || '')) && (
                  <span className="job-details-technician-tag" title="Technician-created job">
                    {job.createdByTechnicianName?.trim() || 'Technician'}
                  </span>
                )}
              </h3>
              
              <div className="job-details-info-grid">
                <div className="job-details-info-column">
                  <div className="job-details-info-group">
                    <span className="job-details-label">Name</span>
                    <span className="job-details-value">{job.clientName}</span>
                  </div>
                  
                  <div className="job-details-info-group">
                    <span className="job-details-label">Email Address</span>
                    <span className="job-details-value">{job.customer_id?.email || job.clientEmail || 'N/A'}</span>
                  </div>
                </div>

                <div className="job-details-info-column">
                  <div className="job-details-info-group">
                    <span className="job-details-label">Contact Number</span>
                    <span className="job-details-value">{job.clientMobileNumber}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="job-details-divider"></div>

            <div className="job-details-section-right">
              <h3 className="job-details-section-title">Customer Vehicle Information</h3>
              
              <div className="job-details-vehicle-box">
                <div className="job-details-info-grid">
                  <div className="job-details-info-column">
                    <div className="job-details-info-group">
                      <span className="job-details-label">Make</span>
                      <span className="job-details-value-dark">
                        {vehicleInfo?.make || "N/A"}
                      </span>
                    </div>
                    
                    <div className="job-details-info-group">
                      <span className="job-details-label">Year</span>
                      <span className="job-details-value-dark">
                        {vehicleInfo?.year || "N/A"}
                      </span>
                    </div>
                  </div>

                  <div className="job-details-info-column">
                    <div className="job-details-info-group">
                      <span className="job-details-label">Model</span>
                      <span className="job-details-value-dark">
                        {vehicleInfo?.model || "N/A"}
                      </span>
                    </div>
                    
                    <div className="job-details-info-group">
                      <span className="job-details-label">Plate Number</span>
                      <span className="job-details-value-dark">
                        {vehicleInfo?.licensePlate || "N/A"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="job-details-info-group">
                <span className="job-details-label">Issue</span>
                <span className="job-details-value">{job.issue}</span>
              </div>

              {/* Source Info */}
              {job.source && (
                <div className="job-details-info-group">
                  <span className="job-details-label">Source</span>
                  <span className="job-details-value">
                    {formatJobSourceLabel(job)}
                    {isSourceLockedJob(job) && (
                      <>
                        {" "}
                        <span className="job-source-locked" title="Source is locked for Technician App and Business Portal jobs">
                          🔒 Locked
                        </span>
                      </>
                    )}
                  </span>
                </div>
              )}

            </div>
          </div>

          {/* Cancellation Reason Section */}
          {job.job_status === 'cancelled' && (job.cancellation_reason || (job.rejection_reasons && job.rejection_reasons.length > 0)) && (
            <div className="job-details-section-full">
              <div className="job-details-cancellation-card">
                <div className="job-details-cancellation-header">
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                    <circle cx="10" cy="10" r="9" stroke="#F04438" strokeWidth="2"/>
                    <path d="M7 7L13 13M13 7L7 13" stroke="#F04438" strokeWidth="2" strokeLinecap="round"/>
                  </svg>
                  <h3 className="job-details-cancellation-title">Cancellation Reason</h3>
                  {job.cancelled_by && (
                    <span className="job-details-cancellation-by">by {job.cancelled_by === 'admin' ? 'Admin' : job.cancelled_by === 'technician' ? 'Technician' : 'Customer'}</span>
                  )}
                </div>
                <p className="job-details-cancellation-text">
                  {job.cancellation_reason || (job.rejection_reasons && job.rejection_reasons[job.rejection_reasons.length - 1]) || 'No reason provided'}
                </p>
                {job.rejection_description && (
                  <p className="job-details-cancellation-description">
                    {job.rejection_description}
                  </p>
                )}
                {job.cancelled_at && (
                  <span className="job-details-cancellation-date">
                    Cancelled on {new Date(job.cancelled_at).toLocaleString('en-US', {
                      month: 'short', day: 'numeric', year: 'numeric',
                      hour: 'numeric', minute: '2-digit', hour12: true
                    })}
                  </span>
                )}
              </div>
            </div>
          )}

          {job.hold_request?.status === 'pending' && (
            <div className="job-details-section-full">
              <div className="job-details-hold-card">
                <div className="job-details-cancellation-header">
                  <h3 className="job-details-cancellation-title">Hold request pending</h3>
                </div>
                <p className="job-details-cancellation-text">
                  {job.hold_request.reason || 'No reason provided'}
                </p>
                {job.hold_request.requested_at && (
                  <span className="job-details-cancellation-date">
                    Requested {new Date(job.hold_request.requested_at).toLocaleString('en-US', {
                      month: 'short', day: 'numeric', year: 'numeric',
                      hour: 'numeric', minute: '2-digit', hour12: true
                    })}
                  </span>
                )}
                <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
                  <button
                    type="button"
                    className="job-details-btn job-details-btn-warning"
                    onClick={handleApproveHoldRequest}
                    disabled={approvingHoldRequest || rejectingHoldRequest}
                  >
                    {approvingHoldRequest ? 'Approving…' : 'Approve hold'}
                  </button>
                  <button
                    type="button"
                    className="job-details-btn job-details-btn-danger"
                    onClick={() => {
                      setRejectHoldNote('');
                      setShowRejectHoldModal(true);
                    }}
                    disabled={approvingHoldRequest || rejectingHoldRequest}
                  >
                    Reject
                  </button>
                </div>
              </div>
            </div>
          )}

          {(job.job_status === 'on_hold' || job.hold_reason) && (
            <div className="job-details-section-full">
              <div className="job-details-hold-card">
                <div className="job-details-cancellation-header">
                  <h3 className="job-details-cancellation-title">
                    {job.job_status === 'on_hold' ? 'On Hold' : 'Previous hold'}
                  </h3>
                  {job.held_by && (
                    <span className="job-details-cancellation-by">
                      by {job.held_by === 'admin' ? 'Admin' : 'Technician'}
                    </span>
                  )}
                </div>
                <p className="job-details-cancellation-text">
                  {job.hold_reason || 'No reason provided'}
                </p>
                {job.status_before_hold && job.job_status === 'on_hold' && (
                  <p className="job-details-cancellation-description">
                    Will resume to {getJobStatusLabel(job.status_before_hold)}
                  </p>
                )}
                {job.scheduled_return_at && (
                  <p className="job-details-cancellation-description">
                    Scheduled return: {new Date(job.scheduled_return_at).toLocaleString('en-US', {
                      month: 'short', day: 'numeric', year: 'numeric',
                    })}
                  </p>
                )}
                {job.on_hold_at && (
                  <span className="job-details-cancellation-date">
                    Put on hold {new Date(job.on_hold_at).toLocaleString('en-US', {
                      month: 'short', day: 'numeric', year: 'numeric',
                      hour: 'numeric', minute: '2-digit', hour12: true
                    })}
                  </span>
                )}
              </div>
            </div>
          )}

          {isFullAdmin && <JobPaymentSection job={job} onChanged={refetch} />}

          {/* Customer e-signature (tech app gates complete on this) */}
          {['arrived', 'in_progress', 'completed'].includes(job.job_status) && (
            <div className="job-details-section-full">
              <h3 className="job-details-section-title">Customer signature</h3>
              {job.customerSignatureUrl ? (
                <div className="job-details-signature-card signed">
                  <img
                    src={job.customerSignatureUrl}
                    alt="Customer signature"
                    className="job-details-signature-img"
                  />
                  {job.customerSignedAt && (
                    <span className="job-details-signature-meta">
                      Signed{' '}
                      {new Date(job.customerSignedAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                        hour12: true,
                      })}
                    </span>
                  )}
                </div>
              ) : job.customerSignatureInvalidatedAt ? (
                <div className="job-details-signature-card cleared">
                  <p className="job-details-signature-banner">
                    Signature cleared — technician must re-collect before completing the job.
                  </p>
                  <span className="job-details-signature-meta">
                    Cleared{' '}
                    {new Date(job.customerSignatureInvalidatedAt).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                      hour12: true,
                    })}
                  </span>
                </div>
              ) : (
                <div className="job-details-signature-card empty">
                  <p className="job-details-signature-empty">Not signed yet</p>
                </div>
              )}
            </div>
          )}

          {/* Calls with the customer, with their recordings */}
          <CustomerCalls kind="job" id={job._id} className="job-details-section-full customer-calls--section" />

          {/* Internal notes from the source lead */}
          {leadId ? (
            <div className="job-details-section-full">
              <div className="job-details-internal-notes-head">
                <h3 className="job-details-section-title">Internal notes</h3>
                <Link className="job-details-lead-link" to={`/leads/${leadId}`}>
                  View lead
                </Link>
              </div>
              <p className="job-details-internal-notes-hint">
                From the lead record — edit on the lead page.
              </p>
              {leadInternalNotes ? (
                <div className="job-details-admin-notes">
                  <div className="admin-note-item">
                    <p className="admin-note-text">{leadInternalNotes}</p>
                  </div>
                </div>
              ) : (
                <p className="job-details-completion-notes-empty">
                  No internal notes on this lead.
                </p>
              )}
            </div>
          ) : null}

          {/* Technician completion notes (added when marking job complete) */}
          {job.job_status === "completed" && (
            <div className="job-details-section-full">
              <h3 className="job-details-section-title">Technician completion notes</h3>
              {job.completion_notes?.trim() ? (
                <div className="job-details-admin-notes">
                  <div className="admin-note-item">
                    <div className="admin-note-header">
                      <span className="admin-note-author">
                        {selectedTechnician
                          ? `${selectedTechnician.firstName} ${selectedTechnician.lastName}`
                          : job.legacyTechnicianName?.trim() || "Technician"}
                      </span>
                      {job.completed_at && (
                        <span className="admin-note-date">
                          {new Date(job.completed_at).toLocaleString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                            hour12: true,
                            timeZone: currentMarket().timezone,
                          })}
                        </span>
                      )}
                    </div>
                    <p className="admin-note-text">{job.completion_notes.trim()}</p>
                  </div>
                </div>
              ) : (
                <p className="job-details-completion-notes-empty">No notes provided</p>
              )}
            </div>
          )}

          {/* Assigned Technician Section */}
          <div className="job-details-section-full">
            <h3 className="job-details-section-title">Assigned Technician</h3>
            
            <div className="job-details-form-group">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                <label className="job-details-form-label" style={{ margin: 0 }}>Assigned Technician</label>
                {reassignAllowed && (
                  <button
                    type="button"
                    className="job-details-reassign-btn"
                    onClick={() => setShowReassignModal(true)}
                  >
                    Reassign
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    refetchTechnicians();
                  }}
                  style={{
                    background: 'none',
                    border: '1px solid #D0D5DD',
                    borderRadius: '6px',
                    padding: '2px 8px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    color: '#344054'
                  }}
                  title="Refresh technician list"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="23 4 23 10 17 10"></polyline>
                    <polyline points="1 20 1 14 7 14"></polyline>
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                  </svg>
                  Refresh
                </button>
              </div>
              <div className="job-details-select-wrapper" ref={techDropdownRef}>
                <div 
                  className={`job-details-select ${technicianFieldLocked ? 'job-details-select-disabled' : ''}`}
                  onClick={() => {
                    if (!technicianFieldLocked && canPickInitialTechnician) {
                      setShowTechDropdown(!showTechDropdown);
                    }
                  }}
                  style={{ 
                    cursor: technicianFieldLocked ? 'not-allowed' : 'pointer' 
                  }}
                  title={
                    reassignAllowed
                      ? 'Use Reassign to move this job to another technician'
                      : technicianFieldLocked
                        ? 'Technician cannot be changed here for this job status'
                        : ''
                  }
                >
                  {selectedTechnician && (
                    <>
                      <TechnicianAvatar
                        technician={selectedTechnician}
                        className="job-details-tech-avatar"
                      />
                      <span className="job-details-select-text">
                        {selectedTechnician.firstName} {selectedTechnician.lastName}
                      </span>
                    </>
                  )}
                  {!selectedTechnician && job?.legacyTechnicianName?.trim() && (
                    <>
                      <img
                        src="/icons/user.svg"
                        alt="Technician"
                        className="job-details-tech-avatar"
                      />
                      <span className="job-details-select-text">
                        {job.legacyTechnicianName.trim()}
                      </span>
                    </>
                  )}
                  {!selectedTechnician && !job?.legacyTechnicianName?.trim() && (
                    <span className="job-details-select-placeholder">Select a technician</span>
                  )}
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="job-details-select-arrow">
                    <path d="M5 7.5L10 12.5L15 7.5" stroke="#667085" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </div>
                
                {showTechDropdown && canPickInitialTechnician && (
                  <div className="job-details-tech-dropdown">
                    <div className="job-details-tech-search">
                      <input
                        type="text"
                        placeholder="Search technicians..."
                        value={techSearch}
                        onChange={(e) => setTechSearch(e.target.value)}
                        className="job-details-tech-search-input"
                      />
                    </div>
                    <div className="job-details-tech-list">
                      {filteredTechnicians.length === 0 && (
                        <div className="job-details-tech-item-empty">No technicians found</div>
                      )}
                      {filteredTechnicians.map(tech => (
                        <div
                          key={tech._id}
                          className="job-details-tech-item"
                          onClick={() => handleTechnicianSelect(tech)}
                        >
                          <TechnicianAvatar
                            technician={tech}
                            alt={tech.firstName}
                            className="job-details-tech-item-avatar"
                          />
                          <div className="job-details-tech-item-info">
                            <div className="job-details-tech-item-name">
                              {tech.firstName} {tech.lastName}
                            </div>
                            <div className="job-details-tech-item-status">
                              {tech.currentStatus}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="job-details-form-group">
              <label className="job-details-form-label">Technician's Vehicle</label>
              <div className="job-details-input-disabled">
                {selectedTechnician?.assignedVehicle && (
                  <>
                    <img 
                      src="/icons/car.png" 
                      alt="Vehicle" 
                      className="job-details-vehicle-icon"
                    />
                    <span className="job-details-input-text-disabled">
                      {[
                        selectedTechnician.assignedVehicle.year,
                        selectedTechnician.assignedVehicle.make?.makeName || selectedTechnician.assignedVehicle.make?.name,
                        selectedTechnician.assignedVehicle.model?.modelName || selectedTechnician.assignedVehicle.model?.name,
                      ].filter(Boolean).join(" ")}
                      {selectedTechnician.assignedVehicle.plateNumber ? ` - ${selectedTechnician.assignedVehicle.plateNumber}` : ""}
                    </span>
                  </>
                )}
                {!selectedTechnician?.assignedVehicle && (
                  <span className="job-details-input-text-disabled">No vehicle assigned</span>
                )}
              </div>
            </div>
          </div>

          {/* Reassignment History Section */}
          {job.reassignment_history && job.reassignment_history.length > 0 && (
            <div className="job-details-section-full">
              <h3 className="job-details-section-title">Reassignment History</h3>
              <div className="reassignment-history">
                {job.reassignment_history.map((reassignment, index) => (
                  <div key={index} className="reassignment-item">
                    <div className="reassignment-icon">
                      <img src="/icons/refresh.svg" alt="Reassigned" />
                    </div>
                    <div className="reassignment-content">
                      <div className="reassignment-text">
                        <strong>Reassigned from:</strong> {reassignment.from_technician?.firstName} {reassignment.from_technician?.lastName}
                        {' '}<strong>to:</strong> {reassignment.to_technician?.firstName} {reassignment.to_technician?.lastName}
                        {reassignment.from_status === "en_route" || reassignment.from_status === "arrived" ? (
                          <span className="reassignment-on-the-way">
                            {reassignment.from_status === "arrived"
                              ? " — taken while they were at the customer"
                              : " — taken while they were on the way"}
                          </span>
                        ) : null}
                      </div>
                      <div className="reassignment-meta">
                        <span className="reassignment-date">
                          {new Date(reassignment.reassigned_at).toLocaleString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                            hour12: true
                          })}
                        </span>
                        {reassignment.reason && (
                          <span className="reassignment-reason">
                            {" "}
                            • {jobReassignReasonLabel(reassignment.reason)}
                            {reassignment.reason_note ? ` — ${reassignment.reason_note}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Job Pricing & Parts Section */}
          <div className="job-details-section-full">
            <h3 className="job-details-section-title">Job Pricing & Parts</h3>
            
            {!isPaid ? (
              /* Before Payment */
              <>
                <div className="job-details-pricing-row">
                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Price</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="0"
                      value={currentEstimate ? `${curShort()} ${currentEstimate.toFixed(2)}` : ''}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Parts Cost</label>
                    <input 
                      type="text" 
                      className="job-details-input job-details-input-error"
                      placeholder="0"
                      value={totalCost ? `${curShort()} ${totalCost.toFixed(2)}` : ''}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Service Charge</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="0"
                      value={serviceCharge ? `${curShort()} ${serviceCharge.toFixed(2)}` : `${curShort()} 0.00`}
                      readOnly
                      disabled
                    />
                  </div>
                </div>

                <div className="job-details-pricing-row">
                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Profit</label>
                    <input 
                      type="text" 
                      className={`job-details-input ${currentProfit >= 0 ? 'job-details-input-success' : 'job-details-input-error'}`}
                      placeholder="0"
                      value={`${curShort()} ${currentProfit.toFixed(2)}`}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Dispatcher Estimate</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="Not set"
                      value={dispatcherEstimate ? `${curShort()} ${dispatcherEstimate.toFixed(2)}` : 'N/A'}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Technician Estimate</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="Not set"
                      value={technicianEstimate ? `${curShort()} ${technicianEstimate.toFixed(2)}` : 'N/A'}
                      readOnly
                      disabled
                    />
                  </div>
                </div>

                {/* Repair Procedures - Integrated */}
                <div className="job-details-repair-procedures">
                  {repairs.length === 0 ? (
                    <div className="job-details-repairs-empty-state">
                      <p className="job-details-empty-text">No repair procedures added yet</p>
                    </div>
                  ) : (
                    repairs.map((repair, index) => (
                      <div key={repair._id || index} className="job-details-repair-item">
                        <div className="job-details-repair-row">
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Repair Procedure</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={repair.name || repair.description || ''}
                              readOnly
                              disabled
                            />
                          </div>
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Parts Cost</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={`${curShort()} ${((Number(repair.cost) || 0) * (repair.quantity || 1)).toFixed(2)}`}
                              readOnly
                              disabled
                            />
                          </div>
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Quantity</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={repair.quantity || '1'}
                              readOnly
                              disabled
                            />
                          </div>
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Price</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={`${curShort()} ${repair.price?.toFixed(2) || '0.00'}`}
                              readOnly
                              disabled
                            />
                          </div>
                        </div>
                        
                        {repair.receipt_image_url && (
                          <div className="job-details-receipt-preview">
                            <div className="job-details-receipt-file">
                              <span className="job-details-receipt-label">Receipt Image</span>
                              <div className="job-details-receipt-item">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                                  <path d="M2 12C2 7.28595 2 4.92893 3.46447 3.46447C4.92893 2 7.28595 2 12 2C16.714 2 19.0711 2 20.5355 3.46447C22 4.92893 22 7.28595 22 12C22 16.714 22 19.0711 20.5355 20.5355C19.0711 22 16.714 22 12 22C7.28595 22 4.92893 22 3.46447 20.5355C2 19.0711 2 16.714 2 12Z" stroke="#494949" strokeWidth="1.5"/>
                                  <circle cx="16" cy="8" r="2" stroke="#494949" strokeWidth="1.5"/>
                                  <path d="M2 12.5001L3.75159 10.9675C4.66286 10.1702 6.03628 10.2159 6.89249 11.0721L11.1822 15.3618C11.8694 16.0491 12.9512 16.1428 13.7464 15.5839L14.0446 15.3744C15.1888 14.5702 16.7369 14.6634 17.7765 15.599L21 18.5001" stroke="#494949" strokeWidth="1.5" strokeLinecap="round"/>
                                </svg>
                                <a 
                                  href={repair.receipt_image_url} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="job-details-receipt-link"
                                >
                                  View Receipt
                                </a>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              /* After Payment */
              <>
                <div className="job-details-pricing-row" style={{ marginTop: '16px' }}>
                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Price</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="0"
                      value={currentEstimate ? `${curShort()} ${currentEstimate.toFixed(2)}` : ''}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Parts Cost</label>
                    <input 
                      type="text" 
                      className="job-details-input job-details-input-error"
                      placeholder="0"
                      value={totalCost ? `${curShort()} ${totalCost.toFixed(2)}` : ''}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Service Charge</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="0"
                      value={serviceCharge ? `${curShort()} ${serviceCharge.toFixed(2)}` : `${curShort()} 0.00`}
                      readOnly
                      disabled
                    />
                  </div>
                </div>

                <div className="job-details-pricing-row">
                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Profit</label>
                    <input 
                      type="text" 
                      className={`job-details-input ${currentProfit >= 0 ? 'job-details-input-success' : 'job-details-input-error'}`}
                      placeholder="0"
                      value={`${curShort()} ${currentProfit.toFixed(2)}`}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Dispatcher Estimate</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="Not set"
                      value={dispatcherEstimate ? `${curShort()} ${dispatcherEstimate.toFixed(2)}` : 'N/A'}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="job-details-form-group">
                    <label className="job-details-form-label">Technician Estimate</label>
                    <input 
                      type="text" 
                      className="job-details-input"
                      placeholder="Not set"
                      value={technicianEstimate ? `${curShort()} ${technicianEstimate.toFixed(2)}` : 'N/A'}
                      readOnly
                      disabled
                    />
                  </div>
                </div>

                {/* Repair Procedures - Integrated */}
                <div className="job-details-repair-procedures">
                  {repairs.length === 0 ? (
                    <div className="job-details-repairs-empty-state">
                      <p className="job-details-empty-text">No repair procedures added yet</p>
                    </div>
                  ) : (
                    repairs.map((repair, index) => (
                      <div key={repair._id || index} className="job-details-repair-item">
                        <div className="job-details-repair-row">
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Repair Procedure</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={repair.name || repair.description || ''}
                              readOnly
                              disabled
                            />
                          </div>
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Parts Cost</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={`${curShort()} ${((Number(repair.cost) || 0) * (repair.quantity || 1)).toFixed(2)}`}
                              readOnly
                              disabled
                            />
                          </div>
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Quantity</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={repair.quantity || '1'}
                              readOnly
                              disabled
                            />
                          </div>
                          <div className="job-details-form-group">
                            <label className="job-details-form-label">Price</label>
                            <input 
                              type="text" 
                              className="job-details-input"
                              value={`${curShort()} ${repair.price?.toFixed(2) || '0.00'}`}
                              readOnly
                              disabled
                            />
                          </div>
                        </div>
                        
                        {repair.receipt_image_url && (
                          <div className="job-details-receipt-preview">
                            <div className="job-details-receipt-file">
                              <span className="job-details-receipt-label">Receipt Image</span>
                              <div className="job-details-receipt-item">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                                  <path d="M2 12C2 7.28595 2 4.92893 3.46447 3.46447C4.92893 2 7.28595 2 12 2C16.714 2 19.0711 2 20.5355 3.46447C22 4.92893 22 7.28595 22 12C22 16.714 22 19.0711 20.5355 20.5355C19.0711 22 16.714 22 12 22C7.28595 22 4.92893 22 3.46447 20.5355C2 19.0711 2 16.714 2 12Z" stroke="#494949" strokeWidth="1.5"/>
                                  <circle cx="16" cy="8" r="2" stroke="#494949" strokeWidth="1.5"/>
                                  <path d="M2 12.5001L3.75159 10.9675C4.66286 10.1702 6.03628 10.2159 6.89249 11.0721L11.1822 15.3618C11.8694 16.0491 12.9512 16.1428 13.7464 15.5839L14.0446 15.3744C15.1888 14.5702 16.7369 14.6634 17.7765 15.599L21 18.5001" stroke="#494949" strokeWidth="1.5" strokeLinecap="round"/>
                                </svg>
                                <a 
                                  href={repair.receipt_image_url} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="job-details-receipt-link"
                                >
                                  View Receipt
                                </a>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {/* Removed standalone Repair Procedures Section - now integrated above */}
        </div>

        {/* Action Buttons */}
        {job.archived && (
          <div className="job-details-archived-banner">
            This job was deleted. It is shown for reference only; nothing on it can be changed.
          </div>
        )}
        {!job.archived && (
        <div className="job-details-actions">
          <button
            className={`job-details-btn ${job.job_status === 'completed' ? 'job-details-btn-secondary' : 'job-details-btn-secondary-disabled'}`}
            onClick={handleDownloadReceipt}
            disabled={job.job_status !== 'completed' || downloadingReceipt}
          >
            {downloadingReceipt ? 'Downloading...' : 'Download Receipt'}
          </button>
          
          <button 
            className={`job-details-btn ${job.job_status === 'cancelled' || job.job_status === 'completed' ? 'job-details-btn-secondary-disabled' : 'job-details-btn-danger'}`}
            onClick={handleCancelJob}
            disabled={cancelling || job.job_status === 'cancelled' || job.job_status === 'completed'}
            title="Technicians cannot cancel — dispatch cancels here."
          >
            {cancelling ? 'Cancelling...' : job.job_status === 'cancelled' ? 'Job Cancelled' : job.job_status === 'completed' ? 'Job Completed' : 'Cancel Job'}
          </button>
          {HOLDABLE_STATUSES.includes(job.job_status) && job.hold_request?.status !== 'pending' && (
            <button
              className="job-details-btn job-details-btn-warning"
              onClick={handleHoldJob}
              disabled={holding}
            >
              {holding ? 'Holding...' : 'Put on hold'}
            </button>
          )}
          {job.job_status === 'on_hold' && job.garage?.phase === 'at_garage' && (
            // A car at the garage comes back through "garage ready" (it
            // tells the technician and the customer); "Resume job" refused
            // it and there was no other button (dispatcher QA, 28 Nov).
            <button
              className="job-details-btn job-details-btn-primary"
              onClick={handleGarageReady}
              disabled={garageReadying}
            >
              {garageReadying ? 'Saving...' : 'Car is ready at the garage'}
            </button>
          )}
          {job.job_status === 'on_hold' && job.garage?.phase !== 'at_garage' && (
            <button
              className="job-details-btn job-details-btn-primary"
              onClick={handleResumeJob}
              disabled={resuming}
            >
              {resuming ? 'Resuming...' : 'Resume job'}
            </button>
          )}
          {COMPLETABLE_STATUSES.includes(job.job_status) && job.assignedTechnician && (
            <button
              className="job-details-btn job-details-btn-primary"
              onClick={() => setShowCompleteModal(true)}
              disabled={completing || job.price == null}
              title={job.price == null ? 'Set the job price first (0 for a free job)' : undefined}
            >
              {completing ? 'Completing...' : 'Mark as completed'}
            </button>
          )}
          {canPickInitialTechnician && (
            <button
              className="job-details-btn job-details-btn-primary"
              onClick={handleSave}
              disabled={!selectedTechnician || feeDue}
              title={feeDue ? 'Waiting for the inspection fee: use "Confirm without payment" above, or wait for the customer to pay.' : undefined}
            >
              Assign technician
            </button>
          )}
        </div>
        )}
      </div>

      <ReassignJobModal
        open={showReassignModal}
        onClose={() => setShowReassignModal(false)}
        job={job}
        onSuccess={() => {
          setSuccessMessage({
            title: "Technician reassigned",
            subtitle: "Both technicians were notified. The job is back in Assigned status.",
          });
          setShowSuccessModal(true);
          refetch();
        }}
      />
      
      {/* Cancel Job Modal with Reason */}
      {showCancelModal && (
        <div className="confirmation-modal-backdrop">
          <div className="confirmation-modal" style={{ maxWidth: '520px' }}>
            <button className="confirmation-modal-close" onClick={resetCancelForm} aria-label="Close">
              <span className="confirmation-modal-close-x">&#10005;</span>
            </button>
            <div className="confirmation-modal-content">
              <img src="/icons/warning.svg" alt="Warning" className="confirmation-modal-icon" width={64} height={64} />
              <div className="confirmation-modal-title">Cancel Job</div>
              <div className="confirmation-modal-message" style={{ marginBottom: '16px' }}>
                Technicians cannot cancel jobs. Cancel here to release the technician and notify the customer. Provide a reason.
              </div>
              
              <div className="cancel-reason-options">
                {[
                  'Customer not available',
                  'Wrong location',
                  'Parts not available',
                  'Vehicle not accessible',
                  'Customer requested cancellation',
                  'Scheduling conflict',
                  'Job created in error',
                  'Other'
                ].map((reason) => (
                  <label key={reason} className={`cancel-reason-option ${cancelReason === reason ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="cancelReason"
                      value={reason}
                      checked={cancelReason === reason}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                    <span>{reason}</span>
                  </label>
                ))}
              </div>

              {cancelReason === 'Other' && (
                <textarea
                  className="cancel-reason-textarea"
                  placeholder="Please describe the reason..."
                  value={cancelReasonText}
                  onChange={(e) => setCancelReasonText(e.target.value)}
                  rows={3}
                />
              )}

              {cancelIsPaid && !isFullAdmin && (
                <p className="pay-error" style={{ marginTop: '12px', textAlign: 'left' }}>
                  This job is paid. Only a Super Admin / Admin can cancel it, with a refund decision.
                </p>
              )}
              {cancelIsPaid && isFullAdmin && (
                <div className="pay-modal-body" style={{ padding: '12px 0 0' }}>
                  <strong>This job is paid. What happens to the money?</strong>
                  <div className="pay-radio-group">
                    {[
                      ['full', 'Full refund'],
                      ['partial', 'Partial refund'],
                      ['none', 'No refund'],
                    ].map(([value, label]) => (
                      <label key={value} className="pay-radio">
                        <input
                          type="radio"
                          name="cancelRefund"
                          value={value}
                          checked={cancelRefund === value}
                          onChange={() => setCancelRefund(value)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  {cancelRefund === 'partial' && (
                    <label className="pay-field">
                      <span className="pay-field-label">Refund amount ({curCode()})</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={cancelRefundAmount}
                        onChange={(e) => setCancelRefundAmount(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="pay-field">
                    <span className="pay-field-label">
                      Refund reason (for finance)<span className="pay-optional"> (defaults to the cancel reason)</span>
                    </span>
                    <input
                      type="text"
                      maxLength={1000}
                      value={cancelRefundReason}
                      onChange={(e) => setCancelRefundReason(e.target.value)}
                    />
                  </label>
                  {cancelRefund !== 'none' && (
                    <span className="pay-field-hint">
                      Opens a refund case; a different Super Admin must approve it before money moves.
                    </span>
                  )}
                </div>
              )}
              {cancelError && (
                <p className="pay-error" style={{ marginTop: '12px', textAlign: 'left' }}>{cancelError}</p>
              )}

              <div className="confirmation-modal-actions" style={{ marginTop: '20px' }}>
                <button className="confirmation-modal-cancel" onClick={resetCancelForm} disabled={cancelling}>
                  Go Back
                </button>
                <button
                  className="confirmation-modal-confirm"
                  onClick={confirmCancelJob}
                  disabled={cancelling || !cancelReason || (cancelReason === 'Other' && !cancelReasonText.trim()) || (cancelIsPaid && !isFullAdmin)}
                  style={{ opacity: (cancelling || !cancelReason || (cancelReason === 'Other' && !cancelReasonText.trim()) || (cancelIsPaid && !isFullAdmin)) ? 0.5 : 1 }}
                >
                  {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCompleteModal && (
        <div className="confirmation-modal-backdrop">
          <div className="confirmation-modal" style={{ maxWidth: '520px' }}>
            <button className="confirmation-modal-close" onClick={() => { setShowCompleteModal(false); setCompleteNotes(''); setCompleteJobRef(''); }} aria-label="Close">
              <span className="confirmation-modal-close-x">&#10005;</span>
            </button>
            <div className="confirmation-modal-content confirmation-modal-content--form">
              <div className="confirmation-modal-title">Mark job as completed</div>
              <div className="confirmation-modal-message" style={{ marginBottom: '16px' }}>
                This closes the job in dispatch. Payment and signature are not required for admin completion.
                {job.payment_status === 'unpaid' && Number(job.price) > 0 && (
                  <>
                    {' '}The customer has not paid: the job is recorded as <strong>pay later</strong>, the customer still
                    owes the bill, and nothing is added to the technician's cash.
                  </>
                )}
                {job.payment_status === 'unpaid' && Number(job.price) === 0 && (
                  <> The price is 0: the job is recorded as free (waived).</>
                )}
              </div>
              <label className="job-details-label" style={{ display: 'block' }}>
                Job ID / reference (optional)
              </label>
              <input
                type="text"
                className="job-details-input"
                value={completeJobRef}
                onChange={(e) => setCompleteJobRef(e.target.value)}
                maxLength={64}
                placeholder="External job reference"
              />
              <label className="job-details-label" style={{ display: 'block', marginTop: '12px' }}>
                Completion notes (optional)
              </label>
              <textarea
                className="cancel-reason-textarea"
                placeholder="Notes for dispatch records"
                value={completeNotes}
                onChange={(e) => setCompleteNotes(e.target.value)}
                rows={3}
                maxLength={2000}
              />
              <div className="confirmation-modal-actions" style={{ marginTop: '20px' }}>
                <button className="confirmation-modal-cancel" onClick={() => { setShowCompleteModal(false); setCompleteNotes(''); setCompleteJobRef(''); }}>
                  Go Back
                </button>
                <button
                  className="confirmation-modal-confirm"
                  onClick={confirmCompleteJob}
                  disabled={completing}
                  style={{ opacity: completing ? 0.5 : 1 }}
                >
                  {completing ? 'Completing...' : 'Mark completed'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showHoldModal && (
        <div className="confirmation-modal-backdrop">
          <div className="confirmation-modal" style={{ maxWidth: '520px' }}>
            <button className="confirmation-modal-close" onClick={() => { setShowHoldModal(false); setHoldReason(''); setHoldReturnDate(''); }} aria-label="Close">
              <span className="confirmation-modal-close-x">&#10005;</span>
            </button>
            <div className="confirmation-modal-content confirmation-modal-content--form">
              <div className="confirmation-modal-title">Put job on hold</div>
              <div className="confirmation-modal-message" style={{ marginBottom: '16px' }}>
                Enter a reason. Dispatch and the technician will see this on the job.
              </div>
              <textarea
                className="cancel-reason-textarea"
                placeholder="Car sent to garage for 2-day maintenance"
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                rows={4}
                maxLength={2000}
              />
              <label className="job-details-label" style={{ display: 'block', marginTop: '12px' }}>
                Scheduled return (optional)
              </label>
              <input
                type="date"
                className="job-details-input"
                value={holdReturnDate}
                onChange={(e) => setHoldReturnDate(e.target.value)}
              />
              <div className="confirmation-modal-actions" style={{ marginTop: '20px' }}>
                <button className="confirmation-modal-cancel" onClick={() => { setShowHoldModal(false); setHoldReason(''); setHoldReturnDate(''); }}>
                  Go Back
                </button>
                <button
                  className="confirmation-modal-confirm"
                  onClick={confirmHoldJob}
                  disabled={!holdReason.trim() || holding}
                  style={{ opacity: (!holdReason.trim() || holding) ? 0.5 : 1 }}
                >
                  {holding ? 'Holding...' : 'Confirm hold'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRejectHoldModal && (
        <div className="confirmation-modal-backdrop">
          <div className="confirmation-modal" style={{ maxWidth: '520px' }}>
            <button className="confirmation-modal-close" onClick={() => { setShowRejectHoldModal(false); setRejectHoldNote(''); }} aria-label="Close">
              <span className="confirmation-modal-close-x">&#10005;</span>
            </button>
            <div className="confirmation-modal-content">
              <div className="confirmation-modal-title">Reject hold request</div>
              <p className="confirmation-modal-subtitle">Optional note for the technician</p>
              <textarea
                className="cancel-reason-textarea"
                placeholder="Reason for rejection (optional)"
                value={rejectHoldNote}
                onChange={(e) => setRejectHoldNote(e.target.value)}
                rows={3}
              />
              <div className="confirmation-modal-actions" style={{ marginTop: '20px' }}>
                <button className="confirmation-modal-cancel" onClick={() => { setShowRejectHoldModal(false); setRejectHoldNote(''); }}>
                  Cancel
                </button>
                <button
                  className="confirmation-modal-confirm"
                  onClick={confirmRejectHoldRequest}
                  disabled={rejectingHoldRequest}
                  style={{ opacity: rejectingHoldRequest ? 0.5 : 1 }}
                >
                  {rejectingHoldRequest ? 'Rejecting…' : 'Reject request'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      
      {/* Success Modal */}
      <SuccessModal
        open={showSuccessModal}
        onClose={() => setShowSuccessModal(false)}
        title={successMessage.title}
        subtitle={successMessage.subtitle}
      />
    </div>
  );
}

export default JobDetails;
