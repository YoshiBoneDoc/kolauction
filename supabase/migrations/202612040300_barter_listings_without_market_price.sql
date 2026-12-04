-- B-1090: allow Direct barter listings for eligible items without a market quote.
begin;

-- NULL records the absence of a market estimate. The existing check still
-- enforces the supported market-value range for quoted listings.
alter table khub_bot.barter_auctions alter column market_value drop not null;

create or replace function public.create_barter_auction(p_item_id integer,p_quantity bigint,p_minimum bigint,p_duration integer,p_end timestamptz,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare p public.profiles%rowtype; c khub_bot.catalog%rowtype; aid uuid; val bigint; ending timestamptz;
begin
 p:=khub_bot.require_verified_trader();
 -- Serialize duplicate publication tokens without taking the financial lock.
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,273));
 select id into aid from khub_bot.barter_auctions where request_id=p_request and seller_id=p.id;
 if found then return aid; end if;
 if p_request is null then raise exception 'Missing publication token.'; end if;
 select * into c from khub_bot.catalog where id=p_item_id;
 if not found or not khub_bot.auction_item_eligible(c) then raise exception 'Choose an eligible catalog item.'; end if;
 if p_quantity is null or p_quantity not between 1 and 5000000000 then raise exception 'Invalid item quantity.'; end if;
 -- An unavailable observation can retain a historical price.
 if exists(select 1 from khub_bot.market_prices where item_id=p_item_id and available) then
  val:=khub_bot.barter_quote(p_item_id,p_quantity);
  if val<40000000 then raise exception 'Barter listings require at least 40m total market value.'; end if;
 end if;
 if p_minimum is not null and p_minimum not between 1 and 20000000000 then raise exception 'Invalid minimum bid market value.'; end if;
 if p_duration is null or p_duration not in (6,12,24,72,168,336,720) then raise exception 'Invalid duration.'; end if;
 ending:=coalesce(p_end,clock_timestamp()+make_interval(hours=>p_duration));
 if ending<=clock_timestamp() or ending>clock_timestamp()+interval '30 days' then raise exception 'Choose an ending within 30 days.'; end if;
 insert into khub_bot.barter_auctions(seller_id,item_id,item,image,quantity,market_value,minimum_value,end_time,request_id)
 values(p.id,c.id,c.name,'https://images.kingdomofloathing.com/'||case when strpos(c.image,'/')>0 then c.image else 'itemimages/'||c.image end,
 p_quantity,val,p_minimum,ending,p_request) returning id into aid;
 return aid;
end; $$;

commit;
