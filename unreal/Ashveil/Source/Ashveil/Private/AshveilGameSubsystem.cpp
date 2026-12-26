#include "AshveilGameSubsystem.h"

#include <algorithm>
#include <cstring>

#include "AshveilBattleImpl.h"
#include "AshveilBattleSession.h"
#include "HAL/PlatformFileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

using namespace ashveil;
using AshveilBridge::ToF;
using AshveilBridge::ToStd;

DEFINE_LOG_CATEGORY_STATIC(LogAshveil, Log, All);

namespace
{
	/** Unreal units per data tile (100 = one metre per tile). */
	constexpr double AshveilTileSize = 100.0;

	FString GameDataDir() { return FPaths::Combine(FPaths::ProjectContentDir(), TEXT("GameData")); }
	FString SavePath(const FString& Slot) { return FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("SaveGames"), Slot + TEXT(".json")); }

	/** Reads data files through Unreal's file layer, so non-ASCII install paths work on Windows. */
	JsonReader UnrealReader(const FString& Dir)
	{
		return [Dir](const std::string& Name, bool bOptional) -> json {
			FString Text;
			const FString Path = FPaths::Combine(Dir, ToF(Name) + TEXT(".json"));
			if (!FFileHelper::LoadFileToString(Text, *Path))
			{
				if (bOptional) return json();
				throw std::runtime_error("Failed to load " + ToStd(Path));
			}
			return json::parse(ToStd(Text));
		};
	}

	const json* FindById(const json* List, const std::string& Id)
	{
		if (!List || !List->is_array()) return nullptr;
		for (const json& E : *List)
			if (str(get(E, "id")) == Id) return &E;
		return nullptr;
	}

	std::optional<Id> MapTerrain(const GameData& D, const FString& MapId)
	{
		if (MapId.IsEmpty() || !D.maps.has(ToStd(MapId))) return std::nullopt;
		if (const json* T = get(D.getMap(ToStd(MapId)), "battleTerrain")) if (truthy(T)) return idOf(*T);
		return std::nullopt;
	}

	/** What the map says about the place, for balls that work better somewhere ("dark", "water", "fishing"). */
	std::vector<std::string> MapPlaces(const GameData& D, const FString& MapId)
	{
		std::vector<std::string> Out;
		if (MapId.IsEmpty() || !D.maps.has(ToStd(MapId))) return Out;
		if (const json* P = get(D.getMap(ToStd(MapId)), "places")) for (const json& E : *P) Out.push_back(E.get<std::string>());
		return Out;
	}

	std::vector<std::string> ToStdList(const TArray<FString>& A)
	{
		std::vector<std::string> Out;
		for (const FString& S : A) Out.push_back(ToStd(S));
		return Out;
	}

	FAshveilEvolution ToEvolution(const Creature& C, const EvoResult& R)
	{
		FAshveilEvolution E;
		E.Uid = ToF(C.uid);
		E.FromSpecies = ToF(R.from);
		E.ToSpecies = ToF(R.to);
		for (const Id& M : R.learned) E.LearnedMoves.Add(ToF(M));
		for (const Id& M : R.offered) E.OfferedMoves.Add(ToF(M));
		return E;
	}
}

void UAshveilGameSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	Rng = std::make_shared<SeededRng>(static_cast<uint32_t>(FDateTime::UtcNow().GetTicks() & 0x7fffffff));
	FString Error;
	if (!ReloadData(Error)) UE_LOG(LogAshveil, Error, TEXT("Game data failed to load: %s"), *Error);
	else NewGame();
}

void UAshveilGameSubsystem::Deinitialize()
{
	ActiveBattle = nullptr;
	Script.reset();
	State.reset();
	Data.reset();
	Super::Deinitialize();
}

bool UAshveilGameSubsystem::ReloadData(FString& OutError)
{
	try
	{
		auto Loaded = std::make_shared<GameData>(UnrealReader(GameDataDir()));
		Script.reset();  // a running script points into the old data
		Data = Loaded;
		if (State) State->bind(*Data);
		return true;
	}
	catch (const std::exception& E)
	{
		OutError = ToF(E.what());
		return false;
	}
}

FString UAshveilGameSubsystem::GetMapJson(const FString& MapId) const
{
	if (!Data || !Data->maps.has(ToStd(MapId))) return FString();
	return ToF(Data->getMap(ToStd(MapId)).dump(2));
}

FString UAshveilGameSubsystem::GetStartMap() const
{
	return Data ? ToF(idOf(Data->world.at("startMap"))) : FString();
}

// ---------------------------------------------------------------------- state
void UAshveilGameSubsystem::NewGame(int32 Seed)
{
	if (!Data) return;
	State = std::make_shared<GameState>(GameState::fresh(*Data, Seed));
	State->bind(*Data);
	Script.reset();
	Meter = std::make_shared<EncounterMeter>();
	Triggers = std::make_shared<TriggerTracker>();
}

bool UAshveilGameSubsystem::GetSwitch(const FString& Key) const { return State && State->getSwitch(ToStd(Key)); }
void UAshveilGameSubsystem::SetSwitch(const FString& Key, bool bValue) { if (State) State->setSwitch(ToStd(Key), bValue); }
int64 UAshveilGameSubsystem::GetVariable(const FString& Key) const { return State ? State->getVar(ToStd(Key)) : 0; }
void UAshveilGameSubsystem::AddVariable(const FString& Key, int64 Amount) { if (State) State->addVar(ToStd(Key), Amount); }
int64 UAshveilGameSubsystem::GetReputation(const FString& Faction) const { return State ? State->getRep(ToStd(Faction)) : 0; }
int32 UAshveilGameSubsystem::GetChapter() const { return State ? State->d.chapter : 0; }
int32 UAshveilGameSubsystem::GetLevelCap() const { return State && Data ? State->levelCap(*Data) : 100; }
TArray<FAshveilQuestView> UAshveilGameSubsystem::GetQuests() const
{
	TArray<FAshveilQuestView> Out;
	if (!State || !Data) return Out;
	const std::vector<ashveil::QuestStatus> All = ashveil::questStatuses(*Data, *State);
	for (size_t i = 0; i < All.size() && i < Data->quests.size(); i++)
	{
		const json& Q = Data->quests[i];
		FAshveilQuestView V;
		V.Id = AshveilBridge::ToF(All[i].id);
		V.Kind = AshveilBridge::ToF(str(get(Q, "kind")));
		V.Title = AshveilBridge::ToF(str(get(Q, "title")));
		V.Summary = AshveilBridge::ToF(str(get(Q, "summary")));
		V.State = AshveilBridge::ToF(All[i].state);
		for (const json& Step : Q.at("steps")) V.Steps.Add(AshveilBridge::ToF(str(get(Step, "text"))));
		for (bool B : All[i].done) V.StepDone.Add(B);
		V.NextStep = All[i].next;
		Out.Add(MoveTemp(V));
	}
	return Out;
}

int64 UAshveilGameSubsystem::GetMoney() const { return State ? State->d.money : 0; }

FString UAshveilGameSubsystem::GetReputationTier(const FString& Faction) const
{
	const json* Tier = State ? State->repTier(ToStd(Faction)) : nullptr;
	return Tier ? ToF(str(get(*Tier, "id"))) : FString();
}

int64 UAshveilGameSubsystem::GetItemCount(const FString& ItemId) const
{
	if (!State) return 0;
	const long long* N = State->d.bag.ptr(ToStd(ItemId));
	return N ? *N : 0;
}

bool UAshveilGameSubsystem::CheckCondition(const FString& ConditionJson) const
{
	if (!State) return false;
	try { return State->checkCondition(json::parse(ToStd(ConditionJson))); }
	catch (const std::exception& E)
	{
		UE_LOG(LogAshveil, Warning, TEXT("Bad condition %s: %s"), *ConditionJson, *ToF(E.what()));
		return false;
	}
}

FAshveilCreatureView UAshveilGameSubsystem::MakeView(const Creature& C) const
{
	FAshveilCreatureView V;
	V.Uid = ToF(C.uid);
	V.SpeciesId = ToF(C.speciesId);
	V.Name = ToF(displayName(*Data, C));
	V.Level = C.level;
	V.HP = C.hp;
	V.MaxHP = maxHp(*Data, C);
	V.Status = C.status ? ToF(*C.status) : FString();
	for (const std::string& T : Data->getSpecies(C.speciesId).types) V.Types.Add(ToF(T));
	V.Ability = ToF(C.ability);
	V.Item = C.item ? ToF(*C.item) : FString();
	V.Gender = ToF(C.gender);
	for (const MoveSlot& M : C.moves)
	{
		FAshveilMoveView MV;
		MV.Id = ToF(M.id);
		MV.PP = M.pp;
		MV.MaxPP = M.maxPp;
		if (Data->moves.has(M.id))
		{
			const MoveDef& Def = Data->getMove(M.id);
			MV.Name = ToF(Def.name);
			MV.Type = ToF(Def.type);
			MV.Category = ToF(Def.category);
			MV.Power = static_cast<int32>(Def.power);
		}
		V.Moves.Add(MV);
	}
	return V;
}

TArray<FAshveilCreatureView> UAshveilGameSubsystem::GetParty() const
{
	TArray<FAshveilCreatureView> Out;
	if (State) for (const Creature& C : State->d.party) Out.Add(MakeView(C));
	return Out;
}

TArray<FAshveilCreatureView> UAshveilGameSubsystem::GetBox() const
{
	TArray<FAshveilCreatureView> Out;
	if (State) for (const Creature& C : State->d.box) Out.Add(MakeView(C));
	return Out;
}

FString UAshveilGameSubsystem::DepositToBox(int32 PartyIndex)
{
	if (!State) return TEXT("No game loaded.");
	const std::string Err = State->deposit(PartyIndex);
	if (Err.empty() && !State->d.box.empty()) healCreature(*Data, State->d.box.back());
	return ToF(Err);
}

FString UAshveilGameSubsystem::WithdrawFromBox(int32 BoxIndex)
{
	return State ? ToF(State->withdraw(BoxIndex)) : FString(TEXT("No game loaded."));
}

FString UAshveilGameSubsystem::SwapWithBox(int32 PartyIndex, int32 BoxIndex)
{
	if (!State) return TEXT("No game loaded.");
	const std::string Err = State->swapWithBox(PartyIndex, BoxIndex);
	if (Err.empty()) healCreature(*Data, State->d.box[BoxIndex]);
	return ToF(Err);
}

bool UAshveilGameSubsystem::TeachMove(const FString& Uid, int32 ForgetIndex, const FString& MoveId)
{
	if (!State) return false;
	const std::string U = ToStd(Uid);
	for (auto* List : {&State->d.party, &State->d.box})
		for (Creature& C : *List)
			if (C.uid == U) return replaceMove(*Data, C, ForgetIndex, ToStd(MoveId));
	return false;
}

// ---------------------------------------------------------------------- getting ready for the next battle
Creature* UAshveilGameSubsystem::PartyMember(int32 Index) const
{
	return Data && State && Index >= 0 && Index < static_cast<int32>(State->d.party.size()) ? &State->d.party[static_cast<size_t>(Index)] : nullptr;
}

TArray<FString> UAshveilGameSubsystem::GetRememberableMoves(int32 PartyIndex, bool bInherited) const
{
	TArray<FString> Out;
	if (const Creature* C = PartyMember(PartyIndex)) for (const ashveil::Id& M : rememberable(*Data, *C, bInherited)) Out.Add(ToF(M));
	return Out;
}

FString UAshveilGameSubsystem::WhyTabletFails(const FString& ItemId, int32 PartyIndex) const
{
	const Creature* C = PartyMember(PartyIndex);
	const json* Item = Data ? Data->items.find(ToStd(ItemId)) : nullptr;
	const json* Teaches = Item ? get(*Item, "teaches") : nullptr;
	return C && Teaches ? ToF(tabletFails(*Data, *C, idOf(*Teaches))) : TEXT("Nothing to learn here.");
}

bool UAshveilGameSubsystem::LearnMove(int32 PartyIndex, const FString& MoveId, int32 ForgetIndex)
{
	Creature* C = PartyMember(PartyIndex);
	return C && learnMove(*Data, *C, ToStd(MoveId), ForgetIndex);
}

int32 UAshveilGameSubsystem::GetCatchUpLevel() const { return Data && State ? State->catchUpLevel(*Data) : 1; }

FAshveilItemResult UAshveilGameSubsystem::CatchUp(int32 PartyIndex)
{
	FAshveilItemResult Out;
	Creature* C = PartyMember(PartyIndex);
	if (!C) return Out;
	const ExpResult R = catchUp(*Data, *C, State->catchUpLevel(*Data), State->levelCap(*Data));
	Out.bUsed = R.levelsGained > 0;
	if (!Out.bUsed) return Out;
	Out.Messages.Add(ToF(displayName(*Data, *C) + " grew to Lv. " + std::to_string(C->level) + "!"));
	for (const ashveil::Id& M : R.offered) { FAshveilMoveOffer O; O.Uid = ToF(C->uid); O.MoveId = ToF(M); Out.MoveOffers.Add(O); }
	EvoTrigger T;
	T.kind = EvoTrigger::LevelUp;
	T.switches = State->d.switches;
	if (std::optional<EvoResult> E = C->hp > 0 ? tryEvolve(*Data, *C, T) : std::nullopt)
	{
		Out.Evolutions.Add(ToEvolution(*C, *E));
		State->noteCaught(E->to);
	}
	return Out;
}

int32 UAshveilGameSubsystem::Train(int32 PartyIndex, int32 Stat, int32 Points)
{
	Creature* C = PartyMember(PartyIndex);
	return C && Stat >= 0 && Stat < 6 ? train(*Data, *C, Stat, Points) : 0;
}

TArray<FAshveilCreatureView> UAshveilGameSubsystem::GetTrainerSheet(const FString& TrainerId, bool& bFormal) const
{
	TArray<FAshveilCreatureView> Out;
	bFormal = false;
	const json* Trainer = Data ? Data->trainers.find(ToStd(TrainerId)) : nullptr;
	if (!Trainer) return Out;
	bFormal = truthy(get(*Trainer, "formal"));
	SeededRng Any(1); // only what the sheet doesn't say (a nature left open, the gender) is drawn, and the battle draws it again
	for (const json& Mon : Trainer->at("party")) Out.Add(MakeView(creatureFromTrainerMon(*Data, Mon, Any)));
	return Out;
}

TArray<FAshveilBagItem> UAshveilGameSubsystem::GetBag() const
{
	TArray<FAshveilBagItem> Out;
	if (!Data || !State) return Out;
	for (const auto& [Id, Count] : State->d.bag)
	{
		const json* Item = Count > 0 ? Data->items.find(Id) : nullptr;
		if (!Item) continue;
		const json* Heal = get(*Item, "heal");
		FAshveilBagItem V;
		V.Id = ToF(Id);
		V.Name = ToF(str(get(*Item, "name")));
		V.Description = ToF(str(get(*Item, "description")));
		V.Count = static_cast<int32>(Count);
		V.Pocket = Heal ? TEXT("medicine") : get(*Item, "capture") ? TEXT("orb") : get(*Item, "inBattle") ? TEXT("battle") : get(*Item, "teaches") ? TEXT("tablet") : TEXT("");
		V.bForOneMove = Heal && truthy(get(*Heal, "pp")) && !truthy(get(*Heal, "everyMove"));
		V.bReusable = truthy(get(*Item, "reusable"));
		Out.Add(V);
	}
	return Out;
}

FAshveilItemResult UAshveilGameSubsystem::UseItem(const FString& ItemId, int32 PartyIndex, int32 MoveIndex)
{
	FAshveilItemResult Out;
	if (!Data || !State || PartyIndex < 0 || PartyIndex >= static_cast<int32>(State->d.party.size())) return Out;
	const std::string Id = ToStd(ItemId);
	const json* Item = Data->items.find(Id);
	const long long* InBag = State->d.bag.ptr(Id);
	if (!Item || !InBag || *InBag <= 0) return Out;
	Creature& C = State->d.party[static_cast<size_t>(PartyIndex)];
	const std::string Name = displayName(*Data, C);

	auto Evolve = [&](EvoTrigger T)
	{
		std::optional<EvoResult> R = tryEvolve(*Data, C, T);
		if (R) Out.Evolutions.Add(ToEvolution(C, *R));
		if (R) State->noteCaught(R->to);
		return R.has_value();
	};
	if (const int Levels = static_cast<int>(num(get(*Item, "levelUp"), 0)); Levels > 0)
	{
		const int Cap = State->levelCap(*Data), Target = std::min({100, Cap, C.level + Levels});
		if (C.level < Target)
		{
			const bool bDown = C.hp <= 0;
			const ExpResult R = gainExp(*Data, C, expForLevel(Target) - C.exp, Cap);
			if (bDown) C.hp = 0; // a new level does not revive it
			Out.bUsed = R.levelsGained > 0;
			if (Out.bUsed) Out.Messages.Add(ToF(Name + " grew to Lv. " + std::to_string(C.level) + "!"));
			for (const ashveil::Id& M : R.offered) { FAshveilMoveOffer O; O.Uid = ToF(C.uid); O.MoveId = ToF(M); Out.MoveOffers.Add(O); }
			EvoTrigger T;
			T.kind = EvoTrigger::LevelUp;
			T.switches = State->d.switches;
			if (Out.bUsed) Evolve(T);
		}
	}
	else if (const json* Mint = get(*Item, "mint"))
	{
		const std::string Nature = str(get(*Mint, "nature"));
		Out.bUsed = C.mintNature.value_or(C.nature) != Nature;
		if (Out.bUsed)
		{
			// its own nature stays, the stats grow as the mint's does
			C.mintNature = Nature == C.nature ? std::nullopt : std::optional<ashveil::Id>(Nature);
			Out.Messages.Add(ToF(Name + "'s stats may grow differently now that it has smelled the " + str(get(*Item, "name")) + "!"));
		}
	}
	else if (get(*Item, "changesAbility"))
	{
		const std::optional<ashveil::Id> Ability = newAbility(*Data, C, *Item);
		Out.bUsed = Ability.has_value();
		if (Ability)
		{
			C.ability = *Ability;
			const json* A = Data->abilities.find(*Ability);
			Out.Messages.Add(ToF(Name + "'s ability became " + (A ? str(get(*A, "name")) : *Ability) + "!"));
		}
	}
	else if (str(get(*Item, "category")) == "evolution")
	{
		EvoTrigger T;
		T.kind = EvoTrigger::Item;
		T.item = Id;
		Out.bUsed = Evolve(T);
	}
	else if (get(*Item, "heal") || get(*Item, "inBattle"))
	{
		if (std::optional<std::vector<std::string>> Lines = treat(*Data, Id, C, Name, MoveIndex))
		{
			Out.bUsed = true;
			for (const std::string& L : *Lines) Out.Messages.Add(ToF(L));
		}
	}
	if (!Out.bUsed) Out.Messages.Add(TEXT("It won't have any effect."));
	else if (!truthy(get(*Item, "reusable"))) State->removeItem(Id);
	return Out;
}

void UAshveilGameSubsystem::HealParty()
{
	if (!State) return;
	for (Creature& C : State->d.party) healCreature(*Data, C);
	State->d.respawn = Respawn{State->d.position.map, State->d.position.x, State->d.position.y};
}

void UAshveilGameSubsystem::SetPlayerPosition(const FString& Map, FVector2D Tile, float HeadingRadians)
{
	if (!State) return;
	State->d.position.map = ToStd(Map);
	State->d.position.x = Tile.X;
	State->d.position.y = Tile.Y;
	State->d.position.heading = HeadingRadians;
}

FString UAshveilGameSubsystem::GetPlayerMap() const { return State ? ToF(State->d.position.map) : FString(); }
FVector2D UAshveilGameSubsystem::GetPlayerTile() const { return State ? FVector2D(State->d.position.x, State->d.position.y) : FVector2D::ZeroVector; }

// Data maps are 2D with y pointing down the screen. Unreal is X forward, Y right, Z up:
// data x -> Unreal Y (right), data y -> Unreal X (towards the camera is -X).
FVector UAshveilGameSubsystem::TileToWorld(FVector2D Tile, float Z) { return FVector(-Tile.Y * AshveilTileSize, Tile.X * AshveilTileSize, Z); }
FVector2D UAshveilGameSubsystem::WorldToTile(FVector World) { return FVector2D(World.Y / AshveilTileSize, -World.X / AshveilTileSize); }

// ---------------------------------------------------------------------- saves
bool UAshveilGameSubsystem::SaveGame(const FString& Slot, FString& OutError)
{
	if (!State) { OutError = TEXT("No game in progress"); return false; }
	const FString Text = ToF(serializeSave(*State));
	if (!FFileHelper::SaveStringToFile(Text, *SavePath(Slot), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
	{
		OutError = TEXT("Could not write ") + SavePath(Slot);
		return false;
	}
	return true;
}

bool UAshveilGameSubsystem::LoadGame(const FString& Slot, FString& OutError)
{
	if (!Data) { OutError = TEXT("Game data is not loaded"); return false; }
	FString Text;
	if (!FFileHelper::LoadFileToString(Text, *SavePath(Slot))) { OutError = TEXT("No save in slot ") + Slot; return false; }
	try
	{
		State = std::make_shared<GameState>(deserializeSave(ToStd(Text)));
		State->bind(*Data);
		Script.reset();
		Meter = std::make_shared<EncounterMeter>();
		Triggers = std::make_shared<TriggerTracker>();
		return true;
	}
	catch (const std::exception& E)
	{
		OutError = ToF(E.what());
		return false;
	}
}

bool UAshveilGameSubsystem::DoesSaveExist(const FString& Slot) const
{
	return FPlatformFileManager::Get().GetPlatformFile().FileExists(*SavePath(Slot));
}

// ---------------------------------------------------------------------- scripts
FAshveilScriptRequest UAshveilGameSubsystem::ToRequest(int Status) const
{
	FAshveilScriptRequest R;
	R.Status = static_cast<ScriptRunner::Status>(Status) == ScriptRunner::Status::Waiting ? EAshveilScriptStatus::Waiting
		: static_cast<ScriptRunner::Status>(Status) == ScriptRunner::Status::Aborted ? EAshveilScriptStatus::Aborted
		: EAshveilScriptStatus::Done;
	if (R.Status != EAshveilScriptStatus::Waiting || !Script) return R;
	const ScriptRequest& Q = Script->request();
	switch (Q.kind)
	{
	case ScriptRequest::Say: R.Kind = EAshveilRequestKind::Say; break;
	case ScriptRequest::Choice: R.Kind = EAshveilRequestKind::Choice; break;
	case ScriptRequest::Battle: R.Kind = EAshveilRequestKind::Battle; break;
	case ScriptRequest::BossBattle: R.Kind = EAshveilRequestKind::BossBattle; break;
	case ScriptRequest::Warp: R.Kind = EAshveilRequestKind::Warp; break;
	case ScriptRequest::Shop: R.Kind = EAshveilRequestKind::Shop; break;
	case ScriptRequest::Service: R.Kind = EAshveilRequestKind::Service; break;
	case ScriptRequest::Sheet: R.Kind = EAshveilRequestKind::Sheet; break;
	case ScriptRequest::Effect: R.Kind = EAshveilRequestKind::Effect; break;
	}
	R.Text = ToF(Q.text);
	R.Speaker = Q.speaker ? ToF(*Q.speaker) : FString();
	for (const std::string& O : Q.options) R.Options.Add(ToF(O));
	R.TrainerId = ToF(Q.trainerId);
	R.SecondTrainerId = Q.secondId ? ToF(*Q.secondId) : FString();
	R.PartnerId = Q.partnerId ? ToF(*Q.partnerId) : FString();
	R.BossId = ToF(Q.bossId);
	R.Map = ToF(Q.map);
	R.ShopId = ToF(Q.shopId);
	R.Service = ToF(Q.service);
	R.bInherited = Q.inherited;
	R.Effect = ToF(Q.effect);
	R.Tile = FVector2D(Q.x, Q.y);
	return R;
}

FAshveilScriptRequest UAshveilGameSubsystem::StartNpcScript(const FString& MapId, const FString& NpcId)
{
	if (!Data || !State || !Data->maps.has(ToStd(MapId))) return FAshveilScriptRequest();
	const json* Npc = FindById(get(Data->getMap(ToStd(MapId)), "npcs"), ToStd(NpcId));
	if (!Npc || !get(*Npc, "script")) return FAshveilScriptRequest();
	Script = std::make_shared<ScriptRunner>((*Npc)["script"], *State, *Data);
	return ToRequest(static_cast<int>(Script->start()));
}

FAshveilScriptRequest UAshveilGameSubsystem::StartTriggerScript(const FString& MapId, const FString& TriggerId)
{
	if (!Data || !State || !Data->maps.has(ToStd(MapId))) return FAshveilScriptRequest();
	const json* Trig = FindById(get(Data->getMap(ToStd(MapId)), "triggers"), ToStd(TriggerId));
	if (!Trig || !get(*Trig, "script")) return FAshveilScriptRequest();
	Script = std::make_shared<ScriptRunner>((*Trig)["script"], *State, *Data);
	return ToRequest(static_cast<int>(Script->start()));
}

FAshveilScriptRequest UAshveilGameSubsystem::ResumeScript(int32 Input)
{
	if (!Script) return FAshveilScriptRequest();
	FAshveilScriptRequest R = ToRequest(static_cast<int>(Script->resume(Input)));
	if (R.Status != EAshveilScriptStatus::Waiting) Script.reset();
	return R;
}

bool UAshveilGameSubsystem::IsScriptRunning() const { return Script && Script->waiting(); }

// ---------------------------------------------------------------------- overworld rules
bool UAshveilGameSubsystem::AddWalkDistance(const FString& MapId, float DistanceInTiles, bool bOnGrass, UAshveilBattleSession*& OutBattle)
{
	OutBattle = nullptr;
	if (!Data || !State || !Meter || !Data->maps.has(ToStd(MapId))) return false;
	std::optional<Creature> Wild = Meter->addDistance(*Data, *State, ToStd(MapId), DistanceInTiles, bOnGrass, *Rng);
	if (!Wild) return false;
	State->d.position.map = ToStd(MapId);
	auto Impl = std::make_shared<FAshveilBattleImpl>();
	Impl->bWild = true;
	Impl->Foes.push_back(std::move(*Wild));
	OutBattle = BeginBattle(Impl);
	return OutBattle != nullptr;
}

bool UAshveilGameSubsystem::UpdateTriggers(const FString& MapId, const TArray<FString>& InsideTriggerIds, bool bRunning, FString& OutTriggerId)
{
	if (!Data || !State || !Triggers || !Data->maps.has(ToStd(MapId))) return false;
	const json* Fired = Triggers->update(*State, Data->getMap(ToStd(MapId)), ToStdList(InsideTriggerIds), bRunning);
	if (!Fired) return false;
	OutTriggerId = ToF(str(get(*Fired, "id")));
	return true;
}

void UAshveilGameSubsystem::ArriveInMap(const FString& MapId, const TArray<FString>& InsideTriggerIds)
{
	if (!Data || !State || !Data->maps.has(ToStd(MapId))) return;
	if (Triggers) Triggers->arrive(Data->getMap(ToStd(MapId)), ToStdList(InsideTriggerIds));
	if (Meter) Meter->reset();
	initPuzzles(*State, Data->getMap(ToStd(MapId)));
}

bool UAshveilGameSubsystem::IsWarpAllowed(const FString& MapId, int32 WarpIndex) const
{
	if (!Data || !State || !Data->maps.has(ToStd(MapId))) return false;
	const json* Warps = get(Data->getMap(ToStd(MapId)), "warps");
	if (!Warps || WarpIndex < 0 || WarpIndex >= static_cast<int32>(Warps->size())) return false;
	return warpAllowed(*State, (*Warps)[static_cast<size_t>(WarpIndex)]);
}

TArray<FString> UAshveilGameSubsystem::GetVisibleNpcIds(const FString& MapId) const
{
	TArray<FString> Out;
	if (!Data || !State || !Data->maps.has(ToStd(MapId))) return Out;
	for (const json* N : visibleNpcs(*State, Data->getMap(ToStd(MapId)))) Out.Add(ToF(str(get(*N, "id"))));
	return Out;
}

FString UAshveilGameSubsystem::GetPuzzleState(const FString& Key) const
{
	if (!State) return FString();
	std::optional<std::string> S = State->getPuzzle(ToStd(Key));
	return S ? ToF(*S) : FString();
}

void UAshveilGameSubsystem::SetPuzzleState(const FString& Key, const FString& NewState)
{
	if (State) State->setPuzzle(ToStd(Key), ToStd(NewState));
}

static FAshveilFastTravelTarget ToTarget(const FastTravelTarget& T)
{
	FAshveilFastTravelTarget O;
	O.Node = ToF(T.node);
	O.Map = ToF(T.map);
	O.Tile = FVector2D(T.x, T.y);
	O.Name = ToF(T.name);
	return O;
}

FAshveilWaystoneResult UAshveilGameSubsystem::UseWaystone(const FString& Node)
{
	FAshveilWaystoneResult R;
	if (!Data || !State) return R;
	WaystoneResult W = useWaystone(*Data, *State, ToStd(Node));
	R.Kind = W.kind == WaystoneResult::Blocked ? EAshveilWaystoneKind::Blocked : W.kind == WaystoneResult::NoCarrier ? EAshveilWaystoneKind::NoCarrier : EAshveilWaystoneKind::Ready;
	R.Node = ToF(W.node);
	R.Text = ToF(W.text);
	R.bNewlyAttuned = W.newlyAttuned;
	for (const FastTravelTarget& T : W.targets) R.Targets.Add(ToTarget(T));
	return R;
}

TArray<FAshveilFastTravelTarget> UAshveilGameSubsystem::GetFastTravelTargets() const
{
	TArray<FAshveilFastTravelTarget> Out;
	if (Data && State) for (const FastTravelTarget& T : fastTravelTargets(*Data, *State)) Out.Add(ToTarget(T));
	return Out;
}

// ---------------------------------------------------------------------- battles
static std::string TrainerLabel(const json& Trainer)
{
	const std::string Class = str(get(Trainer, "class"));
	return (Class.empty() ? "" : Class + " ") + str(get(Trainer, "name"));
}

UAshveilBattleSession* UAshveilGameSubsystem::BeginBattle(std::shared_ptr<FAshveilBattleImpl> Impl)
{
	if (!Data || !State) return nullptr;
	if (!std::any_of(State->d.party.begin(), State->d.party.end(), [](const Creature& C) { return C.hp > 0; }))
	{
		UE_LOG(LogAshveil, Warning, TEXT("Battle not started: the party can't fight"));
		return nullptr;
	}
	const auto TeamOf = [&](const json& Trainer, std::vector<Creature>& Into) { for (const json& Mon : Trainer.at("party")) Into.push_back(creatureFromTrainerMon(*Data, Mon, *Rng)); };
	const ashveil::Id MapId = State->d.position.map;
	// whoever travels along joins in against wild creatures, which come in twos then
	if (Impl->bWild && !Impl->Boss && State->d.partner && Data->trainers.has(*State->d.partner))
	{
		Impl->Partner = &Data->getTrainer(*State->d.partner);
		if (Data->maps.has(MapId)) if (std::optional<Creature> Other = pickWild(*Data, MapId, *Rng)) Impl->Foes.push_back(std::move(*Other));
	}
	std::vector<Creature*> Mine, Theirs;
	State->d.party.reserve(6); // the battle points at these, also while something caught joins them
	Impl->State = State;
	for (Creature& C : State->d.party) Mine.push_back(&C);
	for (const Creature& C : State->d.party) Impl->LevelsBefore[C.uid] = C.level;

	BattleOptions O;
	O.rng = Rng.get();
	O.levelCap = State->levelCap(*Data);
	O.expShare = Data->progression.value("expShare", true);
	O.asksWhoComesIn = true;
	O.offersShift = bOffersShift;
	applyBag(*Data, *State, O);
	O.wild = Impl->bWild;
	O.startTerrain = MapTerrain(*Data, ToF(MapId));
	O.places = MapPlaces(*Data, ToF(MapId));
	if (Impl->Boss)
	{
		O.foeBosses = {Impl->Boss};
		Impl->AiTier = static_cast<int>(num(get(*Impl->Boss, "aiTier"), 1));
		if (const json* Help = get(*Impl->Boss, "helpers"))
		{
			O.helpers.emplace_back();
			for (const json& Mon : Help->at("mons")) O.helpers.back().push_back(creatureFromTrainerMon(*Data, Mon, *Rng));
		}
	}
	if (Impl->Trainer)
	{
		O.foeTrainer = Impl->Trainer;
		O.format = str(get(*Impl->Trainer, "format"), "singles");
		Impl->AiTier = static_cast<int>(num(get(*Impl->Trainer, "aiTier"), 1));
	}
	// the second trainer of a side: their creatures stand behind the first one's
	if (Impl->Second)
	{
		O.foePartner.trainer = Impl->Second;
		O.foePartner.from = static_cast<int>(Impl->Foes.size());
		TeamOf(*Impl->Second, Impl->Foes);
	}
	if (Impl->Partner)
	{
		O.partner.trainer = Impl->Partner;
		O.partner.from = static_cast<int>(Mine.size());
		TeamOf(*Impl->Partner, Impl->Allies);
	}
	if (Impl->Second || Impl->Partner) O.format = "doubles";
	for (Creature& C : Impl->Allies) Mine.push_back(&C);
	for (Creature& C : Impl->Foes) Theirs.push_back(&C);
	Impl->Battle = std::make_unique<Battle>(*Data, Mine, Theirs, O);
	Battle& B = *Impl->Battle;
	if (Impl->Boss)
	{
		std::string Intro = str(get(*Impl->Boss, "entryText"), "{name} appeared!");
		const std::string Name = displayName(*Data, Impl->Foes[0]);
		for (const char* Tok : {"{name}", "{1}"})
			for (size_t P; (P = Intro.find(Tok)) != std::string::npos;) Intro.replace(P, std::strlen(Tok), Name);
		B.msg(Intro);
	}
	else if (Impl->Trainer && Impl->Second) B.msg(TrainerLabel(*Impl->Trainer) + " and " + TrainerLabel(*Impl->Second) + " want to battle!");
	else if (Impl->Trainer) B.msg(TrainerLabel(*Impl->Trainer) + " wants to battle!");
	else for (const Creature& C : Impl->Foes) B.msg("A wild " + displayName(*Data, C) + " appeared!");
	B.start();

	UAshveilBattleSession* S = NewObject<UAshveilBattleSession>(this);
	S->Impl = Impl;
	S->Owner = this;
	ActiveBattle = S;
	return S;
}

UAshveilBattleSession* UAshveilGameSubsystem::StartTrainerBattle(const FString& TrainerId, const FString& MapId, const FString& SecondTrainerId, const FString& PartnerId)
{
	if (!Data || !State || !Data->trainers.has(ToStd(TrainerId))) return nullptr;
	auto Impl = std::make_shared<FAshveilBattleImpl>();
	Impl->Trainer = &Data->getTrainer(ToStd(TrainerId));
	if (Data->trainers.has(ToStd(SecondTrainerId))) Impl->Second = &Data->getTrainer(ToStd(SecondTrainerId));
	if (Data->trainers.has(ToStd(PartnerId))) Impl->Partner = &Data->getTrainer(ToStd(PartnerId));
	for (const json& Mon : (*Impl->Trainer)["party"]) Impl->Foes.push_back(creatureFromTrainerMon(*Data, Mon, *Rng));
	if (!MapId.IsEmpty()) State->d.position.map = ToStd(MapId);
	return BeginBattle(Impl);
}

UAshveilBattleSession* UAshveilGameSubsystem::StartBossBattle(const FString& BossId, const FString& MapId, const FString& PartnerId)
{
	if (!Data || !State || !Data->bosses.has(ToStd(BossId))) return nullptr;
	const json& Def = Data->getBoss(ToStd(BossId));
	const json* Mon = get(Def, "mon");
	if (!Mon) { UE_LOG(LogAshveil, Error, TEXT("Boss %s has no creature defined"), *BossId); return nullptr; }
	auto Impl = std::make_shared<FAshveilBattleImpl>();
	Impl->bWild = true;
	Impl->Boss = &Def;
	if (Data->trainers.has(ToStd(PartnerId))) Impl->Partner = &Data->getTrainer(ToStd(PartnerId));
	Impl->Foes.push_back(creatureFromTrainerMon(*Data, *Mon, *Rng));
	if (!MapId.IsEmpty()) State->d.position.map = ToStd(MapId);
	return BeginBattle(Impl);
}

FString UAshveilGameSubsystem::GetPartner() const { return State && State->d.partner ? ToF(*State->d.partner) : FString(); }

UAshveilBattleSession* UAshveilGameSubsystem::StartWildBattle(const FString& SpeciesId, int32 Level, const FString& MapId)
{
	if (!Data || !Data->species.has(ToStd(SpeciesId))) return nullptr;
	auto Impl = std::make_shared<FAshveilBattleImpl>();
	Impl->bWild = true;
	CreateOptions O;
	O.speciesId = ToStd(SpeciesId);
	O.level = FMath::Clamp(Level, 1, 100);
	Impl->Foes.push_back(createCreature(*Data, O, *Rng));
	if (!MapId.IsEmpty()) State->d.position.map = ToStd(MapId);
	return BeginBattle(Impl);
}

FAshveilBattleOutcome UAshveilGameSubsystem::FinishBattle(UAshveilBattleSession* Session)
{
	FAshveilBattleOutcome Out;
	if (!Session || !Session->Impl || !Session->Impl->Battle || Session->bFinished || !State) return Out;
	Session->bFinished = true;
	FAshveilBattleImpl& I = *Session->Impl;
	Battle& B = *I.Battle;
	const bool bPlayerLost = B.winner && *B.winner == 1;
	Out.bWon = !bPlayerLost && ((B.winner && *B.winner == 0) || B.fled);

	for (const Battle::MoveOffer& O : B.moveOffers)
	{
		FAshveilMoveOffer Offer;
		Offer.Uid = ToF(O.creature->uid);
		Offer.MoveId = ToF(O.move);
		Out.MoveOffers.Add(Offer);
	}
	std::vector<std::string> Finds;
	if (!bPlayerLost)
		for (const Battle::Find& F : B.afterBattleFinds())
		{
			F.creature->item = F.item;
			Finds.push_back(displayName(*Data, *F.creature) + " found " + str(get(Data->items.find(F.item), "name")) + "!");
		}
	for (const Creature* C : B.caught)
	{
		const bool bToBox = State->d.party.size() >= 6;
		Creature Got = *C;
		if (bToBox) healCreature(*Data, Got);
		Out.Messages.Add(ToF(displayName(*Data, Got) + (bToBox ? " was sent to the box." : " joined your team!")));
		State->addCreature(std::move(Got));
		Out.bCaught = true;
	}
	for (const std::string& L : Finds) Out.Messages.Add(ToF(L));
	auto Pay = [&](double Amount, const char* Before, const char* After)
	{
		const long long Sum = static_cast<long long>(Amount * B.prizeMultiplier);
		if (Sum <= 0) return;
		State->d.money += Sum;
		Out.MoneyGained += static_cast<int32>(Sum);
		Out.Messages.Add(ToF(Before + std::to_string(Sum) + After));
	};
	if (B.winner && *B.winner == 0 && I.Trainer) Pay(num(get(*I.Trainer, "reward"), 0) + (I.Second ? num(get(*I.Second, "reward"), 0) : 0), "Got ", " money.");
	if (!bPlayerLost) Pay(B.moneyScattered, "Picked up ", " money!");
	if (bPlayerLost)
	{
		Out.MoneyLost = static_cast<int32>(State->payLoss(*Data));
		for (Creature& C : State->d.party) healCreature(*Data, C);
		Out.bWhitedOut = true;
		if (State->d.respawn)
		{
			Out.RespawnMap = ToF(State->d.respawn->map);
			Out.RespawnTile = FVector2D(FMath::FloorToDouble(State->d.respawn->x) + 0.5, FMath::FloorToDouble(State->d.respawn->y) + 0.5);
		}
		else
		{
			Out.RespawnMap = ToF(idOf(Data->world.at("startMap")));
			Out.RespawnTile = FVector2D(num(get(Data->world, "startX"), 0) + 0.5, num(get(Data->world, "startY"), 0) + 0.5);
		}
		State->d.position.map = ToStd(Out.RespawnMap);
		State->d.position.x = Out.RespawnTile.X;
		State->d.position.y = Out.RespawnTile.Y;
	}
	else if (I.Partner) // whoever fights beside the player looks after everyone when it is over
	{
		for (Creature& C : State->d.party) healCreature(*Data, C);
		Out.Messages.Add(ToF(TrainerLabel(*I.Partner) + " patched up your team."));
	}
	// level-up evolutions for anyone who levelled during the battle and is still standing
	for (Creature& C : State->d.party)
	{
		auto It = I.LevelsBefore.find(C.uid);
		if (C.hp <= 0 || It == I.LevelsBefore.end() || C.level <= It->second) continue;
		EvoTrigger T;
		T.kind = EvoTrigger::LevelUp;
		T.switches = State->d.switches;
		if (std::optional<EvoResult> R = tryEvolve(*Data, C, T))
		{
			Out.Evolutions.Add(ToEvolution(C, *R));
			State->noteCaught(R->to);
		}
	}
	if (ActiveBattle == Session) ActiveBattle = nullptr;
	return Out;
}
