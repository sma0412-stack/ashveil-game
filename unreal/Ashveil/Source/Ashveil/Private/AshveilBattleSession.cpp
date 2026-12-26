#include "AshveilBattleSession.h"

#include <algorithm>

#include "AshveilBattleImpl.h"
#include "AshveilGameSubsystem.h"

using namespace ashveil;
using AshveilBridge::ToF;
using AshveilBridge::ToStd;

namespace
{
	void EnsureSlots(FAshveilBattleImpl& I)
	{
		const size_t N = I.Battle->sides[0].active.size();
		if (I.Chosen.size() != N) I.Chosen.assign(N, std::nullopt);
	}

	bool ValidSlot(const FAshveilBattleImpl& I, int32 Slot)
	{
		const auto& Active = I.Battle->sides[0].active;
		if (Slot < 0 || static_cast<size_t>(Slot) >= Active.size()) return false;
		const BattleCreature* C = Active[static_cast<size_t>(Slot)];
		return !C || C->team == 0; // whoever fights beside the player commands the other place
	}
}

TArray<FString> UAshveilBattleSession::GetNewLog()
{
	TArray<FString> Out;
	if (!Impl || !Impl->Battle) return Out;
	const std::vector<std::string>& Log = Impl->Battle->log;
	for (size_t i = Impl->LogSeen; i < Log.size(); ++i) Out.Add(ToF(Log[i]));
	Impl->LogSeen = Log.size();
	return Out;
}

bool UAshveilBattleSession::IsOver() const { return !Impl || !Impl->Battle || Impl->Battle->ended; }
int32 UAshveilBattleSession::GetWinner() const { return Impl && Impl->Battle && Impl->Battle->winner ? *Impl->Battle->winner : -1; }
bool UAshveilBattleSession::IsWild() const { return Impl && Impl->bWild; }
bool UAshveilBattleSession::IsDoubles() const { return Impl && Impl->Battle && (Impl->Battle->sides[0].active.size() > 1 || Impl->Battle->sides[1].active.size() > 1); }
bool UAshveilBattleSession::IsPartnerSlot(int32 Slot) const
{
	if (!Impl || !Impl->Battle || Slot < 0) return false;
	const auto& Active = Impl->Battle->sides[0].active;
	return static_cast<size_t>(Slot) < Active.size() && Active[static_cast<size_t>(Slot)] && Active[static_cast<size_t>(Slot)]->team != 0;
}
int32 UAshveilBattleSession::GetTurn() const { return Impl && Impl->Battle ? Impl->Battle->turn : 0; }
FString UAshveilBattleSession::GetWeather() const { return Impl && Impl->Battle && Impl->Battle->weather ? ToF(Impl->Battle->weather->id) : FString(); }
FString UAshveilBattleSession::GetTerrain() const { return Impl && Impl->Battle && Impl->Battle->terrain ? ToF(Impl->Battle->terrain->id) : FString(); }

TArray<FAshveilCreatureView> UAshveilBattleSession::GetActive(int32 Side) const
{
	TArray<FAshveilCreatureView> Out;
	if (!Impl || !Impl->Battle || !Owner || Side < 0 || Side > 1) return Out;
	for (BattleCreature* C : Impl->Battle->sides[Side].active)
	{
		FAshveilCreatureView V;
		if (C)
		{
			V = Owner->MakeView(*C->ref);
			// in battle the form, ability, types and stats can differ from the saved creature
			V.Name = ToF(C->name());
			V.MaxHP = C->maxHp();
			V.Ability = ToF(C->ability);
			V.Types.Reset();
			for (const std::string& T : C->types()) V.Types.Add(ToF(T));
			V.bActive = !C->fainted();
			V.BossShields = C->shields;
			V.Team = C->team;
		}
		Out.Add(V);
	}
	return Out;
}

TArray<FAshveilCreatureView> UAshveilBattleSession::GetParty(int32 Side) const
{
	TArray<FAshveilCreatureView> Out;
	if (!Impl || !Impl->Battle || !Owner || Side < 0 || Side > 1) return Out;
	for (const auto& C : Impl->Battle->sides[Side].party)
	{
		FAshveilCreatureView V = Owner->MakeView(*C->ref);
		V.bActive = C->isActive;
		V.Team = C->team;
		Out.Add(V);
	}
	return Out;
}

TArray<int32> UAshveilBattleSession::GetPendingReplacements() const
{
	TArray<int32> Out;
	if (Impl && Impl->Battle) for (int S : Impl->Battle->pendingReplacements(0)) Out.Add(S);
	return Out;
}

TArray<int32> UAshveilBattleSession::GetBench() const
{
	TArray<int32> Out;
	if (Impl && Impl->Battle) for (int P : Impl->Battle->benchFor(0)) Out.Add(P);
	return Out;
}

bool UAshveilBattleSession::CanRunInstead(int32 Slot) const { return Impl && Impl->Battle && ValidSlot(*Impl, Slot) && Impl->Battle->canRunInstead(Slot); }

void UAshveilBattleSession::RunInstead(int32 Slot)
{
	if (!CanRunInstead(Slot)) return;
	Impl->Battle->runInstead(Slot);
	PutBackUnused();
}

FString UAshveilBattleSession::GetShiftOffer() const { return Impl && Impl->Battle && Impl->Battle->offer ? ToF(Impl->Battle->offer->name) : FString(); }

void UAshveilBattleSession::AnswerShift(int32 PartyIndex)
{
	if (!Impl || !Impl->Battle || !Impl->Battle->offer) return;
	const std::vector<int> Bench = Impl->Battle->benchFor(0);
	Impl->Battle->answerShift(std::find(Bench.begin(), Bench.end(), static_cast<int>(PartyIndex)) == Bench.end() ? -1 : static_cast<int>(PartyIndex));
	PutBackUnused();
}

void UAshveilBattleSession::ReplaceFainted(int32 Slot, int32 PartyIndex)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	Impl->Battle->replace(0, Slot, PartyIndex);
	PutBackUnused();
}

void UAshveilBattleSession::ChooseMove(int32 Slot, int32 MoveIndex, int32 TargetSide, int32 TargetSlot, bool bMegaEvolve, bool bZMove, int32 SwitchInAfter, bool bTerastallize)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	std::optional<SlotRef> Target;
	if (TargetSide >= 0 && TargetSlot >= 0) Target = SlotRef{TargetSide, TargetSlot};
	Action A = Action::move(Slot, MoveIndex, Target, bMegaEvolve, bZMove, bTerastallize);
	A.pivotTo = SwitchInAfter;
	Impl->Chosen[static_cast<size_t>(Slot)] = A;
}

static ashveil::BattleCreature* PlayerActive(const FAshveilBattleImpl* Impl, int32 Slot)
{
	if (!Impl || !Impl->Battle) return nullptr;
	auto& Act = Impl->Battle->sides[0].active;
	return ValidSlot(*Impl, Slot) ? Act[static_cast<size_t>(Slot)] : nullptr;
}

bool UAshveilBattleSession::MoveSwitchesUser(int32 Slot, int32 MoveIndex) const
{
	ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	if (!C || MoveIndex < 0 || MoveIndex >= static_cast<int32>(C->ref->moves.size())) return false;
	const ashveil::MoveDef& Mv = Impl->Battle->data.getMove(C->ref->moves[static_cast<size_t>(MoveIndex)].id);
	for (const auto& E : Mv.onHitEffects) if (E.value("type", std::string()) == "selfSwitch") return true;
	return false;
}

bool UAshveilBattleSession::SkipsCommand(int32 Slot) const
{
	ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	return C && (C->volatiles.has("recharge") || C->locked.has_value());
}

bool UAshveilBattleSession::CanSwitchOut(int32 Slot) const
{
	ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	return C && Impl->Battle->canSwitchOut(*C);
}

bool UAshveilBattleSession::CanMegaEvolve(int32 Slot) const
{
	ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	return C && Impl->Battle->canMega(*C);
}

bool UAshveilBattleSession::CanTerastallize(int32 Slot) const
{
	ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	return C && Impl->Battle->canTera(*C);
}

TArray<FString> UAshveilBattleSession::GetZMoves(int32 Slot) const
{
	TArray<FString> Out;
	ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	if (C) for (const auto& M : Impl->Battle->zMoves(*C)) Out.Add(FString(UTF8_TO_TCHAR(M.name.c_str())));
	return Out;
}

void UAshveilBattleSession::ChooseSwitch(int32 Slot, int32 PartyIndex)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::switchTo(Slot, PartyIndex);
}

static bool TakesItem(const std::optional<Action>& A) { return A && (A->kind == Action::Item || A->kind == Action::Capture); }
static bool IsReusable(const FAshveilBattleImpl& Impl, const ashveil::Id& ItemId) { return ashveil::truthy(ashveil::get(Impl.Battle->data.items.find(ItemId), "reusable")); }

FString UAshveilBattleSession::WhyItemFails(int32 Slot, const FString& ItemId, int32 PartyIndex, int32 MoveIndex, int32 TargetSlot) const
{
	const ashveil::BattleCreature* C = PlayerActive(Impl.get(), Slot);
	const std::string Id = ToStd(ItemId);
	if (!C || !Impl->State || !Impl->Battle->data.items.has(Id)) return TEXT("It won't have any effect.");
	const long long* InBag = Impl->State->d.bag.ptr(Id);
	long long Left = InBag ? *InBag : 0;
	// what another creature's turn is already spent on
	if (!IsReusable(*Impl, Id))
		for (size_t i = 0; i < Impl->Chosen.size(); ++i) if (static_cast<int32>(i) != Slot && TakesItem(Impl->Chosen[i]) && Impl->Chosen[i]->itemId == Id) --Left;
	if (Left <= 0) return TEXT("There are none left!");
	std::optional<SlotRef> At;
	if (TargetSlot >= 0) At = SlotRef{1, TargetSlot};
	return ToF(Impl->Battle->itemFails(*C, Id, PartyIndex, MoveIndex, At));
}

void UAshveilBattleSession::ChooseItem(int32 Slot, const FString& ItemId, int32 PartyIndex, int32 MoveIndex)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::useItem(Slot, ToStd(ItemId), PartyIndex, MoveIndex);
}

void UAshveilBattleSession::ChooseCatch(int32 Slot, const FString& BallItemId, int32 TargetSlot)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	std::optional<SlotRef> At;
	if (TargetSlot >= 0) At = SlotRef{1, TargetSlot};
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::capture(Slot, ToStd(BallItemId), At);
}

void UAshveilBattleSession::ChooseRun(int32 Slot)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::run(Slot);
}

void UAshveilBattleSession::ChooseCall(int32 Slot)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::call(Slot);
}

bool UAshveilBattleSession::AllActionsChosen() const
{
	if (!Impl || !Impl->Battle) return false;
	const auto& Active = Impl->Battle->sides[0].active;
	for (const auto& A : Impl->Chosen) if (A && A->kind == Action::Capture) return true;
	for (size_t i = 0; i < Active.size(); ++i)
	{
		if (!Active[i] || Active[i]->fainted() || Active[i]->team != 0) continue;
		if (i >= Impl->Chosen.size() || !Impl->Chosen[i]) return false;
	}
	return true;
}

void UAshveilBattleSession::ThinkAhead(float Milliseconds)
{
	if (!Impl || !Impl->Battle || Impl->Battle->ended || !Impl->Battle->pendingReplacements(0).empty() || Impl->Battle->offer) return;
	if (!Impl->Thoughts) Impl->Thoughts = std::make_unique<Thoughts>(*Impl->Battle, 1, Impl->AiTier);
	Impl->Thoughts->work(Milliseconds);
}

void UAshveilBattleSession::CommitTurn()
{
	if (!Impl || !Impl->Battle || Impl->Battle->ended) return;
	EnsureSlots(*Impl);
	std::vector<Action> Mine;
	for (const auto& A : Impl->Chosen)
	{
		if (!A) continue;
		Mine.push_back(*A);
		if (Impl->State && TakesItem(A) && !IsReusable(*Impl, A->itemId)) Impl->State->removeItem(A->itemId);
	}
	// whoever fights beside the player acts by itself
	for (const Action& A : chooseActions(*Impl->Battle, 0, 0, 1)) Mine.push_back(A);
	std::vector<Action> Theirs = chooseActions(*Impl->Battle, 1, Impl->AiTier, -1, Impl->Thoughts.get());
	Impl->Thoughts.reset();
	Impl->Battle->runTurn(Mine, Theirs);
	Impl->Chosen.assign(Impl->Battle->sides[0].active.size(), std::nullopt);
	PutBackUnused();
}

/** Items that were chosen but not used up after all go back into the bag. */
void UAshveilBattleSession::PutBackUnused()
{
	if (!Impl || !Impl->Battle || !Impl->State) return;
	for (const ashveil::Id& Id : Impl->Battle->takeUnused()) if (!IsReusable(*Impl, Id)) Impl->State->addItem(Id);
}
