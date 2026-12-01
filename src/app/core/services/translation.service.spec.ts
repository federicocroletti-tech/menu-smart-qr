import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";

import { TranslationService } from "./translation.service";

describe("TranslationService", () => {
  it("ignores a previous language response that arrives after the selected language", () => {
    localStorage.removeItem("menu-smart-qr-language");
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(TranslationService);
    const http = TestBed.inject(HttpTestingController);
    const initialRequest = http.expectOne("assets/i18n/it.json");

    service.setLanguage("en");
    http.expectOne("assets/i18n/en.json").flush({ search: "Search" });
    initialRequest.flush({ search: "Cerca" });

    expect(service.getCurrentLanguage()).toBe("en");
    expect(service.translate("search")).toBe("Search");
    http.verify();
    localStorage.removeItem("menu-smart-qr-language");
  });
});
