#include "AshveilBattleSession.h"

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
		return Slot >= 0 && static_cast<size_t>(Slot) < I.Battle->sides[0].active.size();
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
bool UAshveilBattleSession::IsDoubles() const { return Impl && Impl->Battle && Impl->Battle->format == "doubles"; }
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

void UAshveilBattleSession::ReplaceFainted(int32 Slot, int32 PartyIndex)
{
	if (Impl && Impl->Battle && ValidSlot(*Impl, Slot)) Impl->Battle->replace(0, Slot, PartyIndex);
}

void UAshveilBattleSession::ChooseMove(int32 Slot, int32 MoveIndex, int32 TargetSide, int32 TargetSlot, bool bMegaEvolve, bool bZMove)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	std::optional<SlotRef> Target;
	if (TargetSide >= 0 && TargetSlot >= 0) Target = SlotRef{TargetSide, TargetSlot};
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::move(Slot, MoveIndex, Target, bMegaEvolve, bZMove);
}

void UAshveilBattleSession::ChooseSwitch(int32 Slot, int32 PartyIndex)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::switchTo(Slot, PartyIndex);
}

void UAshveilBattleSession::ChooseItem(int32 Slot, const FString& ItemId, int32 PartyIndex)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::useItem(Slot, ToStd(ItemId), PartyIndex);
}

void UAshveilBattleSession::ChooseCatch(int32 Slot, const FString& BallItemId)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::capture(Slot, ToStd(BallItemId));
}

void UAshveilBattleSession::ChooseRun(int32 Slot)
{
	if (!Impl || !Impl->Battle || !ValidSlot(*Impl, Slot)) return;
	EnsureSlots(*Impl);
	Impl->Chosen[static_cast<size_t>(Slot)] = Action::run(Slot);
}

bool UAshveilBattleSession::AllActionsChosen() const
{
	if (!Impl || !Impl->Battle) return false;
	const auto& Active = Impl->Battle->sides[0].active;
	for (size_t i = 0; i < Active.size(); ++i)
	{
		if (!Active[i] || Active[i]->fainted()) continue;
		if (i >= Impl->Chosen.size() || !Impl->Chosen[i]) return false;
	}
	return true;
}

void UAshveilBattleSession::CommitTurn()
{
	if (!Impl || !Impl->Battle || Impl->Battle->ended) return;
	EnsureSlots(*Impl);
	std::vector<Action> Mine;
	for (const auto& A : Impl->Chosen) if (A) Mine.push_back(*A);
	std::vector<Action> Theirs = chooseActions(*Impl->Battle, 1, Impl->AiTier);
	Impl->Battle->runTurn(Mine, Theirs);
	Impl->Chosen.assign(Impl->Battle->sides[0].active.size(), std::nullopt);
}
