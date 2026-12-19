import { useContext, useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { AuctionsContext } from '../context/AuctionsContext';
import { UserContext } from '../context/UserContext';

export default function AdminCompleteTrade({ auctionId, disabled = false, onCompleted }) {
    const { currentUser } = useContext(UserContext) || {};
    const { adminCompleteTrade } = useContext(AuctionsContext) || {};
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const writing = useRef(false);
    const reasonId = useId();

    if (!currentUser?.isAdmin) return null;

    async function complete(event) {
        event.preventDefault();
        if (writing.current || disabled || reason.trim().length < 3) return;
        writing.current = true;
        setPending(true);
        setError('');
        try {
            await adminCompleteTrade(auctionId, reason.trim());
            setOpen(false);
            setReason('');
            onCompleted?.();
        } catch (failure) {
            setError(failure.message);
        } finally {
            writing.current = false;
            setPending(false);
        }
    }

    const buttonClass = 'button-green min-h-9 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800 disabled:opacity-50';

    if (!open) return <button type="button" disabled={disabled} onClick={() => setOpen(true)} className={buttonClass}>Mark trade complete</button>;

    return <form onSubmit={complete} className="max-w-lg space-y-3 rounded-md border border-gray-200 p-3 text-sm">
        <p>Confirm that the seller and buyer both received their side of the exchange.</p>
        <label htmlFor={reasonId} className="block font-semibold">Completion reason</label>
        <textarea id={reasonId} required minLength={3} maxLength={1000} rows={3}
            value={reason} onChange={event => setReason(event.target.value)} disabled={pending}
            className="w-full rounded-md border border-gray-300 bg-white p-2" />
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={disabled || pending || reason.trim().length < 3} className={buttonClass}>{pending ? 'Saving…' : 'Confirm trade completion'}</button>
            <button type="button" disabled={pending} onClick={() => { setOpen(false); setError(''); }} className="text-blue-700 underline disabled:opacity-50">Cancel</button>
        </div>
    </form>;
}

AdminCompleteTrade.propTypes = {
    auctionId: PropTypes.string.isRequired,
    disabled: PropTypes.bool,
    onCompleted: PropTypes.func,
};
