begin;

create table khub_bot.direct_trade_completions (
    auction_id uuid primary key references public.auctions(id) on delete cascade,
    administrator_id uuid not null,
    reason text not null check (char_length(btrim(reason)) between 3 and 1000),
    completed_at timestamptz not null,
    recorded_seller_receipt boolean not null,
    recorded_buyer_receipt boolean not null,
    check (recorded_seller_receipt or recorded_buyer_receipt)
);
alter table khub_bot.direct_trade_completions enable row level security;
revoke all on khub_bot.direct_trade_completions from public, anon, authenticated;

create function public.admin_complete_direct_trade(p_auction_id uuid, p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare
    actor uuid := auth.uid();
    reason text := btrim(p_reason);
    a public.auctions%rowtype;
    record_seller boolean;
    record_buyer boolean;
    recorded_at timestamptz;
begin
    if not khub_bot.is_administrator(actor) then
        raise exception 'Administrator access required.' using errcode='42501';
    end if;
    if reason is null or char_length(reason) not between 3 and 1000 then
        raise exception 'Add a completion reason in 3 to 1,000 characters.';
    end if;

    perform pg_advisory_xact_lock(3888760);
    select * into a from public.auctions where id=p_auction_id for update;
    if not found or a.escrow_mode or a.auction_kind <> 'sell' or a.giveaway_title is not null
        or a.finalized_at is null or a.winner_id is null or a.winner_id=a.seller_id
        or a.status not in ('awaiting_trade', 'completed') then
        raise exception 'Only finalized direct sales with a buyer can be marked complete.';
    end if;
    if a.status='completed' then return; end if;
    if exists (
        select 1 from khub_bot.trade_reports
        where auction_id=a.id and counts_negative and withdrawn_at is null
    ) then
        raise exception 'Review any outstanding incomplete reports in the admin inbox before completing this trade.';
    end if;

    record_seller := coalesce(a.seller_confirmed_at,a.seller_resolved_at) is null;
    record_buyer := coalesce(a.buyer_confirmed_at,a.buyer_resolved_at) is null;
    recorded_at := clock_timestamp();

    -- The existing receipt trigger completes the auction after both sides
    -- are accounted for. Resolved timestamps carry no positive rating.
    update public.auctions
    set seller_resolved_at=case when record_seller then recorded_at else seller_resolved_at end,
        buyer_resolved_at=case when record_buyer then recorded_at else buyer_resolved_at end
    where id=a.id;

    insert into khub_bot.direct_trade_completions
        (auction_id, administrator_id, reason, completed_at, recorded_seller_receipt, recorded_buyer_receipt)
    select id, actor, reason, completed_at, record_seller, record_buyer
    from public.auctions where id=a.id;
end;
$$;

revoke all on function public.admin_complete_direct_trade(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_complete_direct_trade(uuid,text) to authenticated;
-- Add eligibility to the existing admin-only inbox projection.
do $patch$
declare
    definition text := pg_get_functiondef('public.read_support_threads(text,text,integer)'::regprocedure);
    marker text := $marker$'price',a.final_price,'escrow',a.escrow_mode,'status',a.status,$marker$;
begin
    if strpos(definition,marker)=0 then
        raise exception 'Unexpected support thread auction projection.';
    end if;
    execute replace(definition,marker,marker || $fields$
        'can_complete_direct_trade',not a.escrow_mode and a.auction_kind='sell'
            and a.giveaway_title is null and a.status='awaiting_trade'
            and a.finalized_at is not null and a.winner_id is not null and a.winner_id<>a.seller_id,
    $fields$);
end;
$patch$;

notify pgrst,'reload schema';
commit;
