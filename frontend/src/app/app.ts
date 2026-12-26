import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiService } from './api.service';
import { OperationsService } from './shared/operations';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
})
export class App {
  protected readonly api = inject(ApiService);
  protected readonly operations = inject(OperationsService);

  protected enregistrer(jeton: string) {
    if (!jeton.trim()) return;
    this.api.enregistrerJeton(jeton);
    location.reload();
  }
}
