import {
  Component,
  inject
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-temporary-route-page',
  imports: [RouterLink],
  templateUrl: './temporary-route-page.html',
  styleUrl: './temporary-route-page.scss'
})
export class TemporaryRoutePage {
  private readonly route = inject(ActivatedRoute);

  protected readonly title: string;

  constructor() {
    const title = this.route.snapshot.data['title'];
    this.title = typeof title === 'string'
      ? title
      : 'Feature in progress';
  }
}
