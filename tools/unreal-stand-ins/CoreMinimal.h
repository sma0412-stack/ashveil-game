// Stand-ins for the few Unreal types the battle session and the game subsystem use, just enough for a C++ compiler to check that code for
// typos and for calls that no longer fit the core (node tools/check-unreal.mjs). Nothing here is ever run, and Unreal never sees it.
#pragma once
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <type_traits>
#include <vector>

using int32 = int32_t; using int64 = int64_t; using uint8 = uint8_t; using uint32 = uint32_t; using uint64 = uint64_t; using TCHAR = char16_t;
#define TEXT(x) u##x
#define UCLASS(...)
#define USTRUCT(...)
#define UENUM(...)
#define UPROPERTY(...)
#define UFUNCTION(...)
#define UMETA(...)
#define GENERATED_BODY()
#define ASHVEIL_API
#define THIRD_PARTY_INCLUDES_START
#define THIRD_PARTY_INCLUDES_END
#define DECLARE_LOG_CATEGORY_EXTERN(Name, ...) struct FLog##Name {}; extern FLog##Name Name
#define DEFINE_LOG_CATEGORY(Name) FLog##Name Name
#define DEFINE_LOG_CATEGORY_STATIC(Name, ...) struct FLog##Name {}; static FLog##Name Name
template <class C, class... A> void UseForLog(C&, const TCHAR*, A...) {}
#define UE_LOG(Category, Level, ...) UseForLog(Category, __VA_ARGS__)

template <class T> struct TArray {
  std::vector<T> V;
  int32 Add(const T& X) { V.push_back(X); return static_cast<int32>(V.size()) - 1; }
  int32 Num() const { return static_cast<int32>(V.size()); }
  void Reset() { V.clear(); }
  bool IsEmpty() const { return V.empty(); }
  bool IsValidIndex(int32 I) const { return I >= 0 && I < Num(); }
  bool Contains(const T& X) const { for (const T& Y : V) if (Y == X) return true; return false; }
  T& operator[](int32 I) { return V[static_cast<size_t>(I)]; }
  const T& operator[](int32 I) const { return V[static_cast<size_t>(I)]; }
  auto begin() { return V.begin(); } auto end() { return V.end(); } auto begin() const { return V.begin(); } auto end() const { return V.end(); }
};
struct FString {
  std::u16string S;
  FString() = default;
  FString(const TCHAR* T) : S(T) {}
  FString(int32 N, const TCHAR* T) : S(T, static_cast<size_t>(N)) {}
  const TCHAR* operator*() const { return S.c_str(); }
  bool IsEmpty() const { return S.empty(); }
  int32 Len() const { return static_cast<int32>(S.size()); }
  bool operator==(const FString& O) const { return S == O.S; }
  bool operator!=(const FString& O) const { return S != O.S; }
  FString operator+(const FString& O) const { FString R; R.S = S + O.S; return R; }
  FString operator+(const TCHAR* O) const { return *this + FString(O); }
  template <class... A> static FString Printf(const TCHAR*, A...) { return {}; }
};
inline FString operator+(const TCHAR* A, const FString& B) { return FString(A) + B; }
struct FTCHARToUTF8 { explicit FTCHARToUTF8(const TCHAR*) {} const char* Get() const { return ""; } int32 Length() const { return 0; } };
struct FUTF8ToTCHAR { FUTF8ToTCHAR(const char*, int32) {} const TCHAR* Get() const { return u""; } int32 Length() const { return 0; } };
inline const TCHAR* UTF8_TO_TCHAR(const char*) { return u""; }

struct FVector { double X = 0, Y = 0, Z = 0; FVector() = default; FVector(double A, double B, double C) : X(A), Y(B), Z(C) {} static const FVector ZeroVector; };
struct FVector2D { double X = 0, Y = 0; FVector2D() = default; FVector2D(double A, double B) : X(A), Y(B) {} static const FVector2D ZeroVector; };
struct FMath {
  template <class T> static T Clamp(T X, T A, T B) { return X < A ? A : X > B ? B : X; }
  template <class T> static T Max(T A, T B) { return A > B ? A : B; }
  template <class T> static T Min(T A, T B) { return A < B ? A : B; }
  static double FloorToDouble(double X) { return X; }
  static int32 FloorToInt(double X) { return static_cast<int32>(X); }
  static float FRand() { return 0; }
};
struct FDateTime { static FDateTime UtcNow() { return {}; } int64 GetTicks() const { return 0; } };
struct FPaths { template <class... A> static FString Combine(const A&...) { return {}; } static FString ProjectContentDir() { return {}; } static FString ProjectSavedDir() { return {}; } static FString GetPath(const FString& A) { return A; } };
struct FFileHelper {
  enum class EEncodingOptions { ForceUTF8WithoutBOM };
  static bool LoadFileToString(FString&, const TCHAR*) { return true; }
  static bool SaveStringToFile(const FString&, const TCHAR*, EEncodingOptions = EEncodingOptions::ForceUTF8WithoutBOM) { return true; }
};
struct IPlatformFile { bool CreateDirectoryTree(const TCHAR*) { return true; } bool FileExists(const TCHAR*) { return true; } bool MoveFile(const TCHAR*, const TCHAR*) { return true; } bool DeleteFile(const TCHAR*) { return true; } };
struct FPlatformFileManager { static FPlatformFileManager& Get() { static FPlatformFileManager M; return M; } IPlatformFile& GetPlatformFile() { static IPlatformFile F; return F; } };
struct FSubsystemCollectionBase {};

struct UObject { virtual ~UObject() = default; };
struct UGameInstanceSubsystem : UObject { using Super = UGameInstanceSubsystem; virtual void Initialize(FSubsystemCollectionBase&) {} virtual void Deinitialize() {} };
template <class T> struct TObjectPtr {
  T* P = nullptr;
  TObjectPtr() = default; TObjectPtr(T* X) : P(X) {} TObjectPtr(std::nullptr_t) {}
  T* operator->() const { return P; } T& operator*() const { return *P; } operator T*() const { return P; } T* Get() const { return P; }
};
template <class T> std::remove_reference_t<T>&& MoveTemp(T&& X) { return static_cast<std::remove_reference_t<T>&&>(X); }
template <class T> T* NewObject(UObject* = nullptr) { return new T(); }
